""""Light lit (Bluetooth)" sensors: what the fan itself says about its lights.

The H1310 broadcasts a Bluetooth advert (manufacturer 0x8843) whose fifth byte is 1 while
any of its lights is lit and 0 when both are dark (`ec 00 01 04 <lit> 00`, measured
2026-12-21 against all four light combinations). It cannot say WHICH light.

Why it is needed: after a power cut the fan turns its lights back on but keeps reporting
OnOff = off over Matter (2026-12-22), so HA shows "off" and a Matter "off" is ignored.
This sensor is the only local signal that tells the truth; packages/govee_fan_lights.yaml
uses it to repair the Matter state.

Passive: it only listens through HA's Bluetooth proxies. Unavailable when the fan has not
been heard for a while (the master fan stopped advertising once, until a power cycle).
"""

from __future__ import annotations

from homeassistant.components import bluetooth
from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback

MANUFACTURER_ID = 0x8843


async def async_setup_platform(hass: HomeAssistant, config, async_add_entities: AddEntitiesCallback,
                               discovery_info=None) -> None:
    if not discovery_info:
        return
    async_add_entities(GoveeLightLitBle(f["key"], f["name"], f["bluetooth"]) for f in discovery_info["fans"])


class GoveeLightLitBle(BinarySensorEntity):
    _attr_should_poll = False
    _attr_device_class = BinarySensorDeviceClass.LIGHT
    _attr_icon = "mdi:bluetooth"

    def __init__(self, key: str, name: str, address: str) -> None:
        self.entity_id = f"binary_sensor.{key}_ceiling_fan_light_ble"
        self._attr_name = f"{name} light lit (Bluetooth)"
        self._attr_unique_id = f"govee_lan_{key}_light_ble"
        self._address = address.upper()
        self._attr_available = False
        self._attr_is_on = None
        self._attr_extra_state_attributes = {"address": self._address}

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(bluetooth.async_register_callback(
            self.hass, self._on_advert, bluetooth.BluetoothCallbackMatcher(address=self._address, connectable=False),
            bluetooth.BluetoothScanningMode.PASSIVE))
        self.async_on_remove(bluetooth.async_track_unavailable(
            self.hass, self._on_gone, self._address, connectable=False))
        info = bluetooth.async_last_service_info(self.hass, self._address, connectable=False)
        if info:
            self._on_advert(info, None)

    @callback
    def _on_advert(self, info, change) -> None:
        data = info.manufacturer_data.get(MANUFACTURER_ID)
        if not data or len(data) < 5 or data[0] != 0xEC:
            return
        lit = data[4] != 0
        if self._attr_available and lit == self._attr_is_on:
            return
        self._attr_available = True
        self._attr_is_on = lit
        self.async_write_ha_state()

    @callback
    def _on_gone(self, info) -> None:
        self._attr_available = False
        self.async_write_ha_state()
