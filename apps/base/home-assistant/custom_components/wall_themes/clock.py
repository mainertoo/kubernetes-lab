"""World clock cities, alarms and timers for the wall's Clock page.

One small store shared by every screen (kept in .storage, so it survives a restart and holds
the family's cities outside git). Home Assistant decides when something rings; the screens
showing the family dashboard make the sound (wall-time.js). Each ring also fires the event
`wall_clock_ring` (kind, label), so an automation can add a speaker or a phone.

WebSocket commands (any logged-in user): wall_clock/subscribe, /put, /remove, /stop.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from uuid import uuid4

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

KINDS = ("cities", "alarms", "timers")
LIMIT = 30
RING_FOR = 600  # seconds until an unanswered ring stops by itself
TOO_LATE = 600  # Home Assistant was down for longer than this: do not ring afterwards
LABEL = vol.All(str, vol.Strip, vol.Length(max=60))
ITEM_ID = vol.Optional("id")
SCHEMAS = {
    "cities": vol.Schema(
        {
            ITEM_ID: str,
            vol.Required("name"): vol.All(LABEL, vol.Length(min=1)),
            vol.Required("lat"): vol.All(vol.Coerce(float), vol.Range(-90, 90)),
            vol.Required("lon"): vol.All(vol.Coerce(float), vol.Range(-180, 180)),
            vol.Required("tz"): str,
        }
    ),
    "alarms": vol.Schema(
        {
            ITEM_ID: str,
            vol.Required("time"): vol.Match(r"^([01]\d|2[0-3]):[0-5]\d$"),
            vol.Optional("days", default=list): [vol.All(int, vol.Range(0, 6))],  # 0 = Monday
            vol.Optional("label", default=""): LABEL,
            vol.Optional("on", default=True): bool,
        }
    ),
    # running: seconds left when sent; paused: the same, with paused = true
    "timers": vol.Schema(
        {
            ITEM_ID: str,
            vol.Required("left"): vol.All(vol.Coerce(float), vol.Range(1, 86400)),
            vol.Required("total"): vol.All(vol.Coerce(float), vol.Range(1, 172800)),
            vol.Optional("label", default=""): LABEL,
            vol.Optional("paused", default=False): bool,
        }
    ),
}


def next_alarm(alarm: dict[str, Any], now: datetime) -> float | None:
    """Return when the alarm rings next (epoch), in Home Assistant's time zone."""
    if not alarm["on"]:
        return None
    hour, minute = map(int, alarm["time"].split(":"))
    local = dt_util.as_local(now)
    for ahead in range(8):
        day = local.date() + timedelta(days=ahead)
        if alarm["days"] and day.weekday() not in alarm["days"]:
            continue
        at = datetime(day.year, day.month, day.day, hour, minute, tzinfo=local.tzinfo)
        if at.timestamp() > now.timestamp():
            return at.timestamp()
    return None


class WallClock:
    """Hold the lists, wake up for the next ring and tell the screens."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Set up an empty clock."""
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, 1, "wall_clock")
        self.data: dict[str, list[dict[str, Any]]] = {k: [] for k in (*KINDS, "ringing")}
        self._listeners: set[CALLBACK_TYPE] = set()
        self._cancel: CALLBACK_TYPE | None = None

    async def async_load(self) -> None:
        """Read the store and catch up."""
        self.data.update(await self._store.async_load() or {})
        self._check()

    @callback
    def subscribe(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Call the listener after every change."""
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    @callback
    def put(self, kind: str, item: dict[str, Any]) -> None:
        """Add an item, or replace the one with the same id."""
        item = SCHEMAS[kind](item)
        rows, now = self.data[kind], dt_util.utcnow()
        if kind == "cities" and dt_util.get_time_zone(item["tz"]) is None:
            raise vol.Invalid("unknown time zone")
        if kind == "alarms":
            item["at"] = next_alarm(item, now)
        if kind == "timers":
            item["end"] = None if item["paused"] else now.timestamp() + item["left"]
        index = next((i for i, r in enumerate(rows) if r["id"] == item.get("id")), None)
        if index is not None:
            rows[index] = item
        elif len(rows) >= LIMIT:
            raise vol.Invalid(f"no more than {LIMIT}")
        else:
            rows.append({**item, "id": uuid4().hex[:12]})
        self._check()

    @callback
    def remove(self, kind: str, item_id: str) -> None:
        """Remove an item."""
        self.data[kind] = [r for r in self.data[kind] if r["id"] != item_id]
        self._check()

    @callback
    def stop(self, item_id: str, snooze: int | None) -> None:
        """Silence a ring; a snooze is a timer with the same label."""
        ring = next((r for r in self.data["ringing"] if r["id"] == item_id), None)
        if ring is None:
            return  # another screen was first
        self.data["ringing"].remove(ring)
        if snooze and len(self.data["timers"]) < LIMIT:
            seconds = snooze * 60
            self.put("timers", {"left": seconds, "total": seconds, "label": ring["label"] or "Snooze"})
        else:
            self._check()

    @callback
    def _check(self, _now: datetime | None = None) -> None:
        """Start and stop rings that are due, save, tell the screens, plan the next wake-up."""
        utc = dt_util.utcnow()
        now = utc.timestamp()
        data = self.data
        due: list[tuple[str, dict[str, Any], float]] = []
        for alarm in data["alarms"]:
            if alarm.get("at") and alarm["at"] <= now:
                due.append(("alarm", alarm, alarm["at"]))
                if not alarm["days"]:
                    alarm["on"] = False
            alarm["at"] = next_alarm(alarm, utc)  # recomputed, so a new home time zone counts
        for timer in data["timers"]:
            if timer.get("end") and timer["end"] <= now:
                due.append(("timer", timer, timer["end"]))
        data["timers"] = [t for t in data["timers"] if not t.get("end") or t["end"] > now]
        data["ringing"] = [r for r in data["ringing"] if r["until"] > now]
        for kind, item, at in due:
            if now - at < TOO_LATE:
                ring = {"id": uuid4().hex[:12], "kind": kind, "label": item["label"], "at": at}
                data["ringing"].append({**ring, "until": now + RING_FOR})
                self.hass.bus.async_fire("wall_clock_ring", {"kind": kind, "label": item["label"]})
        self._store.async_delay_save(lambda: self.data, 1)
        for listener in list(self._listeners):
            listener()
        times = [a["at"] for a in data["alarms"]] + [t["end"] for t in data["timers"]]
        times = [t for t in times if t] + [r["until"] for r in data["ringing"]]
        if self._cancel:
            self._cancel()
            self._cancel = None
        if times:
            self._cancel = async_track_point_in_utc_time(
                self.hass, self._wake, dt_util.utc_from_timestamp(min(times))
            )

    @callback
    def _wake(self, now: datetime) -> None:
        self._cancel = None
        self._check()


async def async_setup_clock(hass: HomeAssistant) -> None:
    """Load the store and register the commands."""
    clock = WallClock(hass)
    await clock.async_load()

    @websocket_api.websocket_command({vol.Required("type"): "wall_clock/subscribe"})
    @callback
    def ws_subscribe(hass, connection, msg) -> None:
        @callback
        def send() -> None:
            state = {**clock.data, "now": dt_util.utcnow().timestamp()}
            connection.send_message(websocket_api.event_message(msg["id"], state))

        connection.subscriptions[msg["id"]] = clock.subscribe(send)
        connection.send_result(msg["id"])
        send()

    @websocket_api.websocket_command(
        {
            vol.Required("type"): "wall_clock/put",
            vol.Required("kind"): vol.In(KINDS),
            vol.Required("item"): dict,
        }
    )
    @callback
    def ws_put(hass, connection, msg) -> None:
        try:
            clock.put(msg["kind"], msg["item"])
        except vol.Invalid as err:
            connection.send_error(msg["id"], "invalid_format", str(err))
        else:
            connection.send_result(msg["id"])

    @websocket_api.websocket_command(
        {
            vol.Required("type"): "wall_clock/remove",
            vol.Required("kind"): vol.In(KINDS),
            vol.Required("item_id"): str,
        }
    )
    @callback
    def ws_remove(hass, connection, msg) -> None:
        clock.remove(msg["kind"], msg["item_id"])
        connection.send_result(msg["id"])

    @websocket_api.websocket_command(
        {
            vol.Required("type"): "wall_clock/stop",
            vol.Required("item_id"): str,
            vol.Optional("snooze"): vol.All(int, vol.Range(1, 60)),
        }
    )
    @callback
    def ws_stop(hass, connection, msg) -> None:
        clock.stop(msg["item_id"], msg.get("snooze"))
        connection.send_result(msg["id"])

    for command in (ws_subscribe, ws_put, ws_remove, ws_stop):
        websocket_api.async_register_command(hass, command)
