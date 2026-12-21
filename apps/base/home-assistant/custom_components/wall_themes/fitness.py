"""Workouts for the family wall's Fitness page, sent by the Health Auto Export iPhone app.

Each person's phone runs a Health Auto Export "REST API" automation (Data Type: Workouts, JSON)
that POSTs to one Home Assistant webhook. The webhook id is random, made on first start and kept in
.storage/wall_fitness (never in git); an admin reads the address with wall_fitness/webhook. The
automation's name says whose workouts they are ("Darcy workouts"): the page matches it to a person.

Kept: a short summary per workout (type, start, end, duration, energy, distance, heart rate, climb),
for 120 days, de-duplicated by the workout's id, so sending the same days again is harmless.
Routes and per-second data are ignored even when sent.

WebSocket commands: wall_fitness/subscribe (any logged-in user), wall_fitness/webhook (admin).
"""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
import secrets
from typing import Any

from aiohttp import web
import voluptuous as vol

from homeassistant.components import webhook, websocket_api
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

_LOGGER = logging.getLogger(__name__)
KEEP_DAYS = 120
TO_KCAL = {"kcal": 1.0, "cal": 1.0, "kj": 1 / 4.184, "j": 1 / 4184}
TO_KM = {"km": 1.0, "m": 0.001, "mi": 1.609344, "yd": 0.0009144, "ft": 0.0003048}
TO_M = {"m": 1.0, "ft": 0.3048, "km": 1000.0, "mi": 1609.344}


def _qty(value: Any, table: dict[str, float] | None = None) -> float | None:
    """A {qty, units} quantity as a number, converted with the table when it has the units."""
    if isinstance(value, (int, float)):
        return float(value)
    if not isinstance(value, dict) or not isinstance(value.get("qty"), (int, float)):
        return None
    if table is None:
        return float(value["qty"])
    factor = table.get(str(value.get("units", "")).strip().lower())
    return None if factor is None else value["qty"] * factor


def _when(text: Any) -> datetime | None:
    """Health Auto Export dates look like 2026-12-20 09:12:00 -0800."""
    if not isinstance(text, str):
        return None
    for parse in (lambda s: datetime.strptime(s, "%Y-%m-%d %H:%M:%S %z"), datetime.fromisoformat):
        try:
            return parse(text.strip())
        except ValueError:
            continue
    return None


def summarize(w: dict[str, Any]) -> dict[str, Any] | None:
    """The few numbers the wall shows, from one workout of the app's JSON (version 2, or 1)."""
    start, end = _when(w.get("start")), _when(w.get("end"))
    if not start or not w.get("name"):
        return None
    duration = w.get("duration") if isinstance(w.get("duration"), (int, float)) else None
    if duration is None and end:
        duration = (end - start).total_seconds()
    hr = w.get("heartRate") if isinstance(w.get("heartRate"), dict) else {}
    return {
        "id": str(w.get("id") or f"{w['name']}@{start.isoformat()}"),
        "name": str(w["name"])[:60],
        "start": start.isoformat(),
        "end": end.isoformat() if end else None,
        "seconds": round(duration) if duration is not None else None,
        "kcal": _round(_qty(w.get("activeEnergyBurned") or w.get("activeEnergy"), TO_KCAL)),
        "km": _round(_qty(w.get("distance"), TO_KM), 2),
        "climb_m": _round(_qty(w.get("elevationUp"), TO_M)),
        "avg_hr": _round(_qty(hr.get("avg")) or _qty(w.get("avgHeartRate"))),
        "max_hr": _round(_qty(hr.get("max")) or _qty(w.get("maxHeartRate"))),
        "where": w.get("location") if isinstance(w.get("location"), str) else None,
    }


def _round(x: float | None, digits: int = 0) -> float | None:
    if x is None:
        return None
    return round(x) if digits == 0 else round(x, digits)


def find_workouts(body: Any) -> list[dict[str, Any]]:
    """The workouts array, wherever the app put it ({"data": {"workouts": []}} or {"workouts": []})."""
    if isinstance(body, dict):
        for holder in (body.get("data"), body):
            if isinstance(holder, dict) and isinstance(holder.get("workouts"), list):
                return [w for w in holder["workouts"] if isinstance(w, dict)]
    return []


class Workouts:
    """Recent workouts per sender (the Health Auto Export automation's name)."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, 1, "wall_fitness")
        self.webhook_id = ""
        self.by: dict[str, dict[str, dict[str, Any]]] = {}
        self._listeners: set[CALLBACK_TYPE] = set()

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self.by = data.get("workouts", {})
        self.webhook_id = data.get("webhook_id") or secrets.token_hex(24)
        if not data.get("webhook_id"):
            self._save()

    def state(self) -> dict[str, Any]:
        return {"workouts": {who: sorted(W.values(), key=lambda w: w["start"], reverse=True) for who, W in self.by.items()}}

    @callback
    def subscribe(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    @callback
    def _save(self) -> None:
        self._store.async_delay_save(lambda: {"webhook_id": self.webhook_id, "workouts": self.by}, 2)
        for listener in list(self._listeners):
            listener()

    @callback
    def add(self, who: str, workouts: list[dict[str, Any]]) -> int:
        """Keep new or changed workouts; drop ones older than KEEP_DAYS."""
        if not workouts and who not in self.by:
            return 0                                          # nothing sent: no empty sender on the page
        mine, added = self.by.setdefault(who, {}), 0
        for w in workouts:
            s = summarize(w)
            if s and mine.get(s["id"]) != s:
                mine[s["id"]], added = s, added + 1
        cut = (dt_util.now() - timedelta(days=KEEP_DAYS)).isoformat()
        for i in [i for i, w in mine.items() if w["start"] < cut]:
            del mine[i]
        if added:
            self._save()
        return added


async def async_setup_fitness(hass: HomeAssistant) -> None:
    """Load the workouts, open the webhook, register the commands."""
    store = Workouts(hass)
    await store.async_load()

    async def handle(hass: HomeAssistant, webhook_id: str, request: web.Request) -> web.Response:
        who = (request.headers.get("automation-name") or "").strip()[:60] or "Unknown"
        try:
            body = await request.json()
        except ValueError:
            return web.json_response({"error": "expected JSON"}, status=400)
        found = find_workouts(body)
        added = store.add(who, found)
        _LOGGER.info("Health Auto Export %r sent %d workouts, %d new or changed", who, len(found), added)
        return web.json_response({"received": len(found), "new": added})

    webhook.async_register(hass, "wall_themes", "Family wall workouts", store.webhook_id, handle, local_only=False, allowed_methods=["POST"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_fitness/subscribe"})
    @callback
    def ws_subscribe(hass, connection, msg) -> None:
        @callback
        def send() -> None:
            connection.send_message(websocket_api.event_message(msg["id"], store.state()))

        connection.subscriptions[msg["id"]] = store.subscribe(send)
        connection.send_result(msg["id"])
        send()

    @websocket_api.websocket_command({vol.Required("type"): "wall_fitness/webhook"})
    @websocket_api.require_admin
    @callback
    def ws_webhook(hass, connection, msg) -> None:
        connection.send_result(msg["id"], {"path": f"/api/webhook/{store.webhook_id}"})

    for command in (ws_subscribe, ws_webhook):
        websocket_api.async_register_command(hass, command)
