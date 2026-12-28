"""Scores for leagues ESPN does not carry (the IIHF World Juniors), from TSN's public sports API.

TSN's API sends no CORS header, so the wall's Sports page cannot read it directly; this module
fetches it for the page. Two TSN calls are merged per league:
- schedule: every game of the tournament, play-off slots included (TBD until set); TSN caches it
  for up to an hour, so it is read every 10 minutes.
- scoreboard: yesterday, today and tomorrow, live (TSN caches 5 s); read at most every 20 s,
  and only while a page is asking.
A scoreboard copy of a game replaces the schedule's. Only leagues in LEAGUES can be asked for,
so the command cannot be used to fetch other addresses.

WebSocket command: wall_sports/tsn {league} (any logged-in user) -> {events, updated}
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

_LOGGER = logging.getLogger(__name__)
BASE = "https://next-gen.sports.bellmedia.ca/v2"
UA = "Mozilla/5.0 (X11; Linux) HomeAssistant-wall-sports/1.0"
LEAGUES = {"iihf_juniors": "hockey", "iihf_men": "hockey", "iihf_women": "hockey"}
SCHEDULE_TTL = 600
LIVE_TTL = 20


def _events(data: Any) -> list[dict]:
    """Both payload shapes: schedule = {date: [game]}, scoreboard = [{events: [game]}]."""
    if isinstance(data, dict):
        return [g for day in data.values() if isinstance(day, list) for g in day]
    if isinstance(data, list):
        return [g for block in data if isinstance(block, dict) for g in block.get("events") or []]
    return []


def _slim(g: dict) -> dict | None:
    e = g.get("event") or {}
    if g.get("isDeleted") or "top" not in e:
        return None
    side = lambda t: {k: t.get(k) for k in ("name", "shortName", "seoIdentifier", "score", "record", "seed", "points", "hasWon", "shootoutScore")}
    return {"id": g.get("id"), "date": g.get("date"), "time": e.get("dateGMT"), "status": e.get("status"), "statusId": e.get("statusId"),
            "clock": e.get("formattedTime"), "round": e.get("title"), "venue": e.get("venue"), "tv": e.get("broadcast"),
            "top": side(e["top"]), "bottom": side(e["bottom"]), "updated": g.get("lastUpdate")}


class TsnLeague:
    def __init__(self, hass: HomeAssistant, league: str) -> None:
        self.hass, self.league, self.sport = hass, league, LEAGUES[league]
        self.sched: dict[str, dict] = {}
        self.live: dict[str, dict] = {}
        self.t_sched = self.t_live = 0.0
        self.lock = asyncio.Lock()

    async def _get(self, path: str) -> list[dict]:
        url = f"{BASE}/{path}/sports/{self.sport}/leagues/{self.league}"
        r = await async_get_clientsession(self.hass).get(url, params={"brand": "tsn", "lang": "en"}, headers={"User-Agent": UA}, timeout=15)
        r.raise_for_status()
        return [x for x in map(_slim, _events(await r.json(content_type=None))) if x]

    async def events(self) -> dict:
        async with self.lock:
            now = time.monotonic()
            if now - self.t_sched > SCHEDULE_TTL or not self.sched:
                try:
                    self.sched = {g["id"]: g for g in await self._get("schedule")}
                    self.t_sched = now
                except Exception as err:   # keep the last good copy
                    _LOGGER.warning("TSN schedule for %s failed: %s", self.league, err)
            if now - self.t_live > LIVE_TTL:
                try:
                    self.live = {g["id"]: g for g in await self._get("scoreboard")}
                    self.t_live = now
                except Exception as err:
                    _LOGGER.warning("TSN scoreboard for %s failed: %s", self.league, err)
            merged = {**self.sched, **self.live}
            if not merged:
                raise RuntimeError("no data")
            return {"events": sorted(merged.values(), key=lambda g: g.get("time") or ""), "updated": time.time()}


def async_setup_sports(hass: HomeAssistant) -> None:
    leagues: dict[str, TsnLeague] = {}

    @websocket_api.websocket_command({vol.Required("type"): "wall_sports/tsn", vol.Required("league"): vol.In(list(LEAGUES))})
    @websocket_api.async_response
    async def ws_tsn(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        lg = leagues.setdefault(msg["league"], TsnLeague(hass, msg["league"]))
        try:
            conn.send_result(msg["id"], await lg.events())
        except Exception as err:
            conn.send_error(msg["id"], "unavailable", f"TSN scores are not available: {err}")

    websocket_api.async_register_command(hass, ws_tsn)
