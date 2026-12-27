"""Govee LAN: local control of the Govee H1310 ceiling fans' extras over the Govee LAN API.

Matter (python-matter-server) runs these fans: on/off, the six speeds (percentage), one
shared brightness and colour for both lights (the Matter brightness stays the master dimmer
over each light's own). What Matter cannot reach, the fan accepts as
plain Govee command frames passed through the LAN API (`ptReal`, UDP 4003, "LAN Control" on
in the Govee app). This integration sends them:

    govee_lan.light_power(host, light, on)     light: top | bottom
    govee_lan.set_direction(host, reverse)
    govee_lan.set_zone_color(host, zone, hs_color | rgb_color | color_temp_kelvin)
                                               zone: top | bottom; kelvin 2700-6500 = white LEDs
    govee_lan.set_zone_brightness(host, zone, brightness_pct)    1-100, that light only
    govee_lan.set_ring_colors(host, colors)    8 RGB colours, one per top-ring section
    govee_lan.start_ring_spin(host, colors, interval)            rotate them round the ring
    govee_lan.stop_effect(host)

Any command to a fan stops a spin running on that fan.

It also adds binary_sensor.<key>_ceiling_fan_light_ble per fan listed in the config: whether
the fan's own Bluetooth advert says a light is lit (binary_sensor.py; used to repair Matter
after a power cut). Send-only: the fans' replies (UDP
4002) are blocked by the IoT firewall, and they carry no per-light state anyway (tested
2026-12-21), so callers keep their own state.

Frames and test notes: frames.py. Git-managed: the `home-assistant-cc-govee-lan` ConfigMap,
mounted read-only at /config/custom_components/govee_lan, loaded by the `govee_lan:` key in
packages/govee_fan_lights.yaml.
"""

from __future__ import annotations

import asyncio
import logging
import socket
from typing import Any

import voluptuous as vol

from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
import homeassistant.helpers.config_validation as cv
from homeassistant.helpers import discovery
from homeassistant.util.color import color_hs_to_RGB, color_temperature_to_rgb

from . import frames as fr

_LOGGER = logging.getLogger(__name__)
DOMAIN = "govee_lan"
PORT = 4003
FRAME_GAP = 0.05  # seconds between frames of one command

LIGHTS = {"bottom": fr.BOTTOM, "top": fr.TOP}
ZONES = {"bottom": (0,), "top": fr.RING_ZONES}

RGB = vol.All(vol.ExactSequence([cv.byte, cv.byte, cv.byte]), vol.Coerce(tuple))
HOST = {vol.Required("host"): cv.string}

FAN = vol.Schema({vol.Required("key"): cv.slug, vol.Required("name"): cv.string,
                  vol.Required("bluetooth"): cv.string})
CONFIG_SCHEMA = vol.Schema(
    {DOMAIN: vol.Any(None, vol.Schema({vol.Optional("fans", default=[]): [FAN]}))}, extra=vol.ALLOW_EXTRA)


class _Sender:
    """One UDP socket for all fans, plus the running spin task per fan."""

    def __init__(self) -> None:
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._sock.setblocking(False)
        self._spins: dict[str, asyncio.Task] = {}

    async def send(self, host: str, frames: list[bytes]) -> None:
        for i, f in enumerate(frames):
            if i:
                await asyncio.sleep(FRAME_GAP)
            try:
                self._sock.sendto(fr.ptreal_message([f]), (host, PORT))
            except OSError as err:
                raise HomeAssistantError(f"Govee LAN send to {host} failed: {err}") from err
            _LOGGER.debug("sent %s to %s", f.hex(), host)

    def stop_spin(self, host: str) -> None:
        task = self._spins.pop(host, None)
        if task:
            task.cancel()

    def start_spin(self, hass: HomeAssistant, host: str, colors: list, interval: float) -> None:
        self.stop_spin(host)

        async def spin() -> None:
            step = 0
            try:
                while True:
                    rotated = colors[step:] + colors[:step]
                    await self.send(host, fr.pattern_frames(rotated))
                    step = (step + 1) % len(colors)
                    await asyncio.sleep(interval)
            except asyncio.CancelledError:
                pass
            except HomeAssistantError as err:
                _LOGGER.warning("ring spin on %s stopped: %s", host, err)

        self._spins[host] = hass.async_create_background_task(spin(), f"govee_lan spin {host}")


async def async_setup(hass: HomeAssistant, config: dict[str, Any]) -> bool:
    sender = _Sender()

    async def light_power(call: ServiceCall) -> None:
        host = call.data["host"]
        if call.data["light"] == "top" and not call.data["on"]:
            sender.stop_spin(host)
        await sender.send(host, [fr.light_power(LIGHTS[call.data["light"]], call.data["on"])])

    async def set_direction(call: ServiceCall) -> None:
        host = call.data["host"]
        await sender.send(host, [fr.direction(call.data["reverse"])])

    async def set_zone_color(call: ServiceCall) -> None:
        host, zone = call.data["host"], call.data["zone"]
        if "color_temp_kelvin" in call.data:
            k = call.data["color_temp_kelvin"]
            out = fr.zone_color_temp(k, color_temperature_to_rgb(k), ZONES[zone])
        elif "rgb_color" in call.data:
            out = fr.zone_color(call.data["rgb_color"], ZONES[zone])
        elif "hs_color" in call.data:
            h, s = call.data["hs_color"]
            out = fr.zone_color(color_hs_to_RGB(float(h), float(s)), ZONES[zone])
        else:
            raise HomeAssistantError("give hs_color, rgb_color or color_temp_kelvin")
        if zone == "top":
            sender.stop_spin(host)
        await sender.send(host, [out])

    async def set_zone_brightness(call: ServiceCall) -> None:
        # Does not stop a spin: the spin only sends colours.
        await sender.send(call.data["host"],
                          [fr.zone_brightness(call.data["brightness_pct"], ZONES[call.data["zone"]])])

    async def set_ring_colors(call: ServiceCall) -> None:
        host = call.data["host"]
        sender.stop_spin(host)
        await sender.send(host, fr.pattern_frames(list(call.data["colors"])))

    async def start_ring_spin(call: ServiceCall) -> None:
        colors = [tuple(c) for c in call.data["colors"]]
        fr.pattern_frames(colors)  # validates: 8 colours
        sender.start_spin(hass, call.data["host"], colors, call.data["interval"])

    async def stop_effect(call: ServiceCall) -> None:
        sender.stop_spin(call.data["host"])

    reg = hass.services.async_register
    reg(DOMAIN, "light_power", light_power,
        vol.Schema({**HOST, vol.Required("light"): vol.In(LIGHTS), vol.Required("on"): cv.boolean}))
    reg(DOMAIN, "set_direction", set_direction,
        vol.Schema({**HOST, vol.Required("reverse"): cv.boolean}))
    reg(DOMAIN, "set_zone_color", set_zone_color,
        vol.Schema({**HOST, vol.Required("zone"): vol.In(ZONES),
                    vol.Exclusive("hs_color", "colour"): vol.ExactSequence([vol.Coerce(float), vol.Coerce(float)]),
                    vol.Exclusive("rgb_color", "colour"): RGB,
                    vol.Exclusive("color_temp_kelvin", "colour"): vol.All(
                        vol.Coerce(int), vol.Range(min=fr.KELVIN_MIN, max=fr.KELVIN_MAX))}))
    reg(DOMAIN, "set_zone_brightness", set_zone_brightness,
        vol.Schema({**HOST, vol.Required("zone"): vol.In(ZONES),
                    vol.Required("brightness_pct"): vol.All(vol.Coerce(float), vol.Range(min=1, max=100))}))
    colors = vol.All(cv.ensure_list, [RGB], vol.Length(min=8, max=8))
    reg(DOMAIN, "set_ring_colors", set_ring_colors, vol.Schema({**HOST, vol.Required("colors"): colors}))
    reg(DOMAIN, "start_ring_spin", start_ring_spin,
        vol.Schema({**HOST, vol.Required("colors"): colors,
                    vol.Optional("interval", default=1.5): vol.All(vol.Coerce(float), vol.Range(min=0.5, max=60))}))
    reg(DOMAIN, "stop_effect", stop_effect, vol.Schema(HOST))

    fans = (config.get(DOMAIN) or {}).get("fans") or []
    if fans:
        hass.async_create_task(discovery.async_load_platform(
            hass, Platform.BINARY_SENSOR, DOMAIN, {"fans": fans}, config))
    return True
