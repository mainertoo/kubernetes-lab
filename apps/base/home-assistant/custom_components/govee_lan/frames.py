"""Govee H1310 ceiling fan command frames (pure functions, no Home Assistant imports).

Every frame is the plain 20-byte Govee command: the payload, zero-padded to 19 bytes, then
the XOR of those 19 bytes. It is sent base64-encoded inside a LAN API `ptReal` message.
All of these were tested on a real H1310 on 2026-12-21, watched from the room:

    33 36 <light> <on>         light 00 = bottom light, 01 = top ring; on 00/01
    33 31 02 <reverse>         fan direction: 01 reverse, 00 forward
    33 05 15 01 R G B 00 00 00 00 00 <mask lo> <mask hi>
                               colour the zones in the mask: bit 0 = bottom light,
                               bits 1-8 = the top ring's eight sections
    33 05 15 02 <0-100> <mask lo> <mask hi>
                               brightness of the zones in the mask (added 2026-12-27)
    33 05 15 01 FF FF FF <K hi> <K lo> <white R G B> <mask lo> <mask hi>
                               white at a colour temperature, 2700-6500 K, on the white
                               LEDs (added 2026-12-27)

The last two come from lasswellt/govee-homeassistant PR #380 (an H1310 on firmware 1.00.31)
and were tested on the master fan (firmware 1.00.43) on 2026-12-27, watched from the room:
each light dims on its own; 2700 K and 6500 K give clean warm and cool whites; a later colour
or white keeps the light's brightness; the Matter brightness dims BOTH lights on top of their
own, like a master dimmer, and each comes back to its own level; a ring brightness change
during a spin leaves the spin running.

Fan on/speed (`33 31 01 0N`) also works, but Matter's percentage reaches all six speeds,
so the integration does not need it. `33 31 00 xx` does NOT stop the fan.
"""

from __future__ import annotations

import base64
import json

BOTTOM = 0
TOP = 1
RING_ZONES = tuple(range(1, 9))  # top ring sections 1-8
ALL_ZONES = (0, *RING_ZONES)


def frame(payload: bytes | list[int]) -> bytes:
    """Pad to 19 bytes and append the XOR checksum."""
    body = bytes(payload)
    if len(body) > 19:
        raise ValueError(f"frame payload is {len(body)} bytes, max 19")
    body = body + bytes(19 - len(body))
    check = 0
    for b in body:
        check ^= b
    return body + bytes([check])


def ptreal_message(frames: list[bytes]) -> bytes:
    """The LAN API message carrying one or more frames."""
    return json.dumps(
        {"msg": {"cmd": "ptReal", "data": {"command": [base64.b64encode(f).decode() for f in frames]}}}
    ).encode()


def light_power(light: int, on: bool) -> bytes:
    if light not in (BOTTOM, TOP):
        raise ValueError(f"light must be {BOTTOM} (bottom) or {TOP} (top), not {light}")
    return frame([0x33, 0x36, light, 0x01 if on else 0x00])


def direction(reverse: bool) -> bytes:
    return frame([0x33, 0x31, 0x02, 0x01 if reverse else 0x00])


KELVIN_MIN = 2700
KELVIN_MAX = 6500


def _mask(zones: list[int] | tuple[int, ...]) -> list[int]:
    mask = 0
    for z in zones:
        if z not in ALL_ZONES:
            raise ValueError(f"zone {z} out of range 0-8")
        mask |= 1 << z
    if not mask:
        raise ValueError("no zones given")
    return [mask & 0xFF, mask >> 8]


def _byte(v: float) -> int:
    return max(0, min(255, int(round(v))))


def zone_color(rgb: tuple[int, int, int], zones: list[int] | tuple[int, ...]) -> bytes:
    r, g, b = (_byte(v) for v in rgb)
    return frame([0x33, 0x05, 0x15, 0x01, r, g, b, 0, 0, 0, 0, 0, *_mask(zones)])


def zone_brightness(pct: int, zones: list[int] | tuple[int, ...]) -> bytes:
    """Brightness 1-100 % of the zones (0 is refused: switch the light off instead)."""
    pct = int(round(pct))
    if not 1 <= pct <= 100:
        raise ValueError(f"brightness must be 1-100 %, not {pct}")
    return frame([0x33, 0x05, 0x15, 0x02, pct, *_mask(zones)])


def zone_color_temp(kelvin: int, white_rgb: tuple[float, float, float],
                    zones: list[int] | tuple[int, ...]) -> bytes:
    """White at `kelvin` (clamped to 2700-6500); `white_rgb` is its RGB approximation."""
    k = max(KELVIN_MIN, min(KELVIN_MAX, int(round(kelvin))))
    r, g, b = (_byte(v) for v in white_rgb)
    return frame([0x33, 0x05, 0x15, 0x01, 0xFF, 0xFF, 0xFF, k >> 8, k & 0xFF, r, g, b, *_mask(zones)])


def pattern_frames(colors: list[tuple[int, int, int]]) -> list[bytes]:
    """One colour per top-ring section (8 colours), merged so equal colours share a frame."""
    if len(colors) != len(RING_ZONES):
        raise ValueError(f"a ring pattern needs {len(RING_ZONES)} colours, got {len(colors)}")
    groups: dict[tuple[int, int, int], list[int]] = {}
    for zone, rgb in zip(RING_ZONES, colors):
        groups.setdefault(tuple(rgb), []).append(zone)
    return [zone_color(rgb, zones) for rgb, zones in groups.items()]
