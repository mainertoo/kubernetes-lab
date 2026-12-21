"""The wall's PIN: a short "sudo" for grown-up actions on the family wall.

The wall signs in as an ordinary (non-admin) Home Assistant user. Actions behind the PIN only run
here, on the server, while that user is unlocked: editing chores (Donetick update/delete/create),
deleting calendar events, changing the Snow mountains and the slideshow's albums. A correct PIN
unlocks the user for UNLOCK_S seconds (each protected action extends it). Home Assistant admins are
always unlocked and set the PIN. Five wrong PINs lock the pad for LOCKOUT_S seconds.

The PIN is kept only as a PBKDF2 hash with its salt in .storage/wall_admin (never in git).
binary_sensor.wall_pin_unlocked is on while a wall user is unlocked; the dashboard uses it to show
cards that cannot ask for the PIN themselves (Donetick's "Add a chore" card).

Limit: a user who can send Home Assistant commands directly could still call those services with
the wall's login. This guards the touch screen, not the account.

WebSocket commands: wall_admin/status, /unlock, /lock, /call, /calendar_delete (any logged-in
user; checked here) and wall_admin/set_pin (admin).
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.storage import Store

UNLOCK_S = 180
LOCKOUT_S = 300
TRIES = 5
SENSOR = "binary_sensor.wall_pin_unlocked"
ROUNDS = 200_000
# Services the wall may call through wall_admin/call, and only while unlocked.
ALLOWED = {("donetick", "update_task"), ("donetick", "delete_task"), ("donetick", "create_task")}
DATA = "wall_admin"


def _hash(pin: str, salt: bytes) -> str:
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, ROUNDS).hex()


class Admin:
    """The PIN hash and who is unlocked until when."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, 1, "wall_admin")
        self._pin: dict[str, str] = {}
        self._until: dict[str, float] = {}
        self._fails: dict[str, tuple[int, float]] = {}
        self._timer = None

    async def async_load(self) -> None:
        self._pin = (await self._store.async_load() or {}).get("pin", {})
        self._publish()

    @property
    def pin_set(self) -> bool:
        return bool(self._pin.get("hash"))

    def unlocked(self, user) -> bool:
        return bool(user and (user.is_admin or self._until.get(user.id, 0) > time.time()))

    def left(self, user) -> int:
        return 0 if user.is_admin else max(0, round(self._until.get(user.id, 0) - time.time()))

    @callback
    def _publish(self) -> None:
        """Keep the sensor right, and switch it off when the last window ends."""
        now = time.time()
        live = [u for u in self._until.values() if u > now]
        self.hass.states.async_set(SENSOR, "on" if live else "off", {"friendly_name": "Wall PIN unlocked", "icon": "mdi:lock-open-variant" if live else "mdi:lock"})
        if self._timer:
            self._timer()
            self._timer = None
        if live:
            self._timer = async_call_later(self.hass, min(live) - now + 0.5, callback(lambda _now: self._publish()))

    @callback
    def touch(self, user) -> None:
        if not user.is_admin:
            self._until[user.id] = time.time() + UNLOCK_S
            self._publish()

    @callback
    def lock(self, user) -> None:
        self._until.pop(user.id, None)
        self._publish()

    async def async_unlock(self, user, pin: str) -> dict[str, Any]:
        count, until = self._fails.get(user.id, (0, 0.0))
        if until > time.time():
            return {"ok": False, "wait": round(until - time.time())}
        if not self.pin_set:
            return {"ok": False, "no_pin": True}
        good = await self.hass.async_add_executor_job(_hash, pin, bytes.fromhex(self._pin["salt"]))
        if hmac.compare_digest(good, self._pin["hash"]):
            self._fails.pop(user.id, None)
            self.touch(user)
            return {"ok": True, "left": self.left(user)}
        count += 1
        self._fails[user.id] = (0, time.time() + LOCKOUT_S) if count >= TRIES else (count, 0.0)
        return {"ok": False, "tries_left": 0 if count >= TRIES else TRIES - count, "wait": LOCKOUT_S if count >= TRIES else 0}

    async def async_set(self, pin: str) -> None:
        salt = secrets.token_bytes(16)
        self._pin = {"salt": salt.hex(), "hash": await self.hass.async_add_executor_job(_hash, pin, salt)}
        await self._store.async_save({"pin": self._pin})
        self._until.clear()
        self._publish()


def allowed(hass: HomeAssistant, connection, msg_id: int) -> bool:
    """For other modules' protected commands: True, or an error sent to the screen."""
    admin: Admin | None = hass.data.get(DATA)
    if admin and admin.unlocked(connection.user):
        admin.touch(connection.user)
        return True
    connection.send_error(msg_id, "pin_required", "Enter the wall PIN first")
    return False


async def async_setup_admin(hass: HomeAssistant) -> None:
    admin = hass.data[DATA] = Admin(hass)
    await admin.async_load()

    @websocket_api.websocket_command({vol.Required("type"): "wall_admin/status"})
    @callback
    def ws_status(hass, connection, msg) -> None:
        u = connection.user
        connection.send_result(msg["id"], {"pin_set": admin.pin_set, "unlocked": admin.unlocked(u), "left": admin.left(u), "admin": u.is_admin})

    @websocket_api.websocket_command({vol.Required("type"): "wall_admin/unlock", vol.Required("pin"): vol.All(str, vol.Length(min=4, max=8))})
    @websocket_api.async_response
    async def ws_unlock(hass, connection, msg) -> None:
        connection.send_result(msg["id"], await admin.async_unlock(connection.user, msg["pin"]))

    @websocket_api.websocket_command({vol.Required("type"): "wall_admin/lock"})
    @callback
    def ws_lock(hass, connection, msg) -> None:
        admin.lock(connection.user)
        connection.send_result(msg["id"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_admin/set_pin", vol.Required("pin"): vol.All(str, vol.Match(r"^\d{4,8}$"))})
    @websocket_api.require_admin
    @websocket_api.async_response
    async def ws_set_pin(hass, connection, msg) -> None:
        await admin.async_set(msg["pin"])
        connection.send_result(msg["id"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_admin/call", vol.Required("domain"): str, vol.Required("service"): str, vol.Optional("data", default={}): dict})
    @websocket_api.async_response
    async def ws_call(hass, connection, msg) -> None:
        if (msg["domain"], msg["service"]) not in ALLOWED:
            connection.send_error(msg["id"], "not_allowed", "Not a wall action")
            return
        if not allowed(hass, connection, msg["id"]):
            return
        try:
            await hass.services.async_call(msg["domain"], msg["service"], msg["data"], blocking=True)
        except Exception as err:  # noqa: BLE001 - shown on the wall as is
            connection.send_error(msg["id"], "failed", str(err))
            return
        connection.send_result(msg["id"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_admin/calendar_delete", vol.Required("entity_id"): str, vol.Required("uid"): str, vol.Optional("recurrence_id"): vol.Any(str, None)})
    @websocket_api.async_response
    async def ws_calendar_delete(hass, connection, msg) -> None:
        from homeassistant.components.calendar.const import DATA_COMPONENT  # noqa: PLC0415 - only when used

        if not allowed(hass, connection, msg["id"]):
            return
        entity = hass.data[DATA_COMPONENT].get_entity(msg["entity_id"]) if DATA_COMPONENT in hass.data else None
        if entity is None:
            connection.send_error(msg["id"], "not_found", "No such calendar")
            return
        try:
            await entity.async_delete_event(msg["uid"], recurrence_id=msg.get("recurrence_id"))
        except Exception as err:  # noqa: BLE001
            connection.send_error(msg["id"], "failed", str(err))
            return
        connection.send_result(msg["id"])

    for command in (ws_status, ws_unlock, ws_lock, ws_set_pin, ws_call, ws_calendar_delete):
        websocket_api.async_register_command(hass, command)
