"""Snow reports for the wall's Snow page and the voice assistant.

Sources, both public and fetched only when somebody looks or asks (at most once per half hour
per mountain), for the household's own screens:
- onthesnow.com: every mountain. Depth, new snow, lifts, runs, a week back and a week ahead.
- mtnpowder.com, the feed some resorts publish for their own site (FEEDS): first-hand depth,
  lift by lift, conditions by elevation, road status and the resort's own words.

The family's mountains live in .storage/wall_snow, never in git. Values are metric inside;
the page and the voice answer convert them to the units Home Assistant uses.

WebSocket commands (any logged-in user): wall_snow/subscribe, /search, /add, /remove, /move.
Action: wall_themes.snow_report(mountain) returns plain sentences and numbers for the assistant.
"""

from __future__ import annotations

import asyncio
from datetime import date
import html
import json
import logging
import re
import time
from typing import Any

import aiohttp
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import (
    CALLBACK_TYPE,
    HomeAssistant,
    ServiceCall,
    SupportsResponse,
    callback,
)
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_system import US_CUSTOMARY_SYSTEM

_LOGGER = logging.getLogger(__name__)
SITE = "https://www.onthesnow.com"
FRESH = 1800  # seconds
LIST_FRESH = 7 * 86400
LIMIT = 24
TIMEOUT = aiohttp.ClientTimeout(total=25)
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; family wall display)"}
ID = re.compile(r"[a-z0-9-]+/[a-z0-9-]+")
FEEDS = {
    "vermont/stratton-mountain": 1,
    "west-virginia/snowshoe-mountain-resort": 2,
    "ontario/blue-mountain": 3,
    "quebec/tremblant": 4,
    "colorado/winter-park-resort": 5,
    "colorado/steamboat": 6,
    "utah/deer-valley-resort": 49,
    "california/bear-mountain": 57,
    "california/snow-summit": 58,
    "california/june-mountain": 59,
    "california/mammoth-mountain-ski-area": 60,
    "california/palisades-tahoe": 61,
    "utah/solitude-mountain-resort": 65,
    "vermont/sugarbush": 70,
    "washington/crystal-mountain-wa": 80,
    "colorado/arapahoe-basin-ski-area": 93,
}
# names people use that the list does not have; they win over a namesake
ALSO = {"california/bear-mountain": "big bear", "california/snow-summit": "big bear"}
SMALL = {"wa", "at", "of", "the", "ski", "area", "resort", "mountain", "mt", "snow", "in", "and"}


class SnowError(Exception):
    """No report could be read."""


def num(value: Any, scale: float = 1) -> float | None:
    """Read a number; the feeds write "--" or null for "not reported"."""
    try:
        return round(float(value) * scale, 1)
    except (TypeError, ValueError):
        return None


def text(value: Any) -> str | None:
    """Turn a piece of HTML into plain paragraphs."""
    if not isinstance(value, str) or value.strip() in ("", "--"):
        return None
    value = re.sub(r"(?i)<br\s*/?>|</(p|div|li|h\d)>", "\n", value)
    value = html.unescape(re.sub(r"<[^>]+>", "", value)).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in value.splitlines()]
    return "\n".join(line for line in lines if line)[:4000] or None


def page_rows(page: str) -> dict[str, Any]:
    """Read the data a Next.js page carries for its own scripts: numbered JSON rows."""
    chunks = re.findall(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', page)
    data = "".join(json.loads(f'"{c}"') for c in chunks).encode()
    rows: dict[str, Any] = {}
    at = 0
    while at < len(data):
        match = re.match(rb"([0-9a-f]+):", data[at : at + 20])
        end = data.find(b"\n", at)
        end = len(data) if end < 0 else end
        if match is None:
            at = end + 1
            continue
        key, at = match[1].decode(), at + match.end()
        if data[at : at + 1] == b"T":  # a text row: its length in hex, then the text
            comma = data.index(b",", at)
            at = comma + 1 + int(data[at + 1 : comma], 16)
            continue
        try:
            rows[key] = json.loads(data[at:end])
        except ValueError:
            pass
        at = end + 1
    return rows


def resolve(value: Any, rows: dict[str, Any], depth: int = 0) -> Any:
    """Follow "$1a" references between the rows."""
    if depth > 8:
        return None
    if isinstance(value, str) and re.fullmatch(r"\$[0-9a-f]+", value):
        return resolve(rows.get(value[1:]), rows, depth + 1)
    if isinstance(value, dict):
        return {k: resolve(v, rows, depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [resolve(v, rows, depth + 1) for v in value]
    return value


def pair(value: Any) -> dict[str, Any]:
    """Return open and total, as numbers or None."""
    value = value if isinstance(value, dict) else {}
    return {"open": value.get("open"), "total": value.get("total") or None}


def parse_page(page: str, mountain: str) -> dict[str, Any]:
    """Read one mountain's report from its OnTheSnow page."""
    rows, slug = page_rows(page), mountain.split("/")[1]
    keys = ("slug", "snow", "lifts", "runs", "status", "updatedAt", "weather", "forecast")
    found = next(
        (r for r in rows.values() if isinstance(r, dict) and r.get("slug") == slug and all(k in r for k in keys)),
        None,
    )
    if found is None:
        raise SnowError("the report page has changed or is empty")
    raw = {k: resolve(found.get(k), rows) for k in (*keys, "title", "region", "terrain", "website")}
    snow, status = raw["snow"] or {}, raw["status"] or {}
    depth = {"base": num(snow.get("base")), "mid": num(snow.get("middle")), "summit": num(snow.get("summit"))}
    if any(depth.values()):  # a zero next to a real depth means "not measured there"
        depth = {k: v or None for k, v in depth.items()}
    days = []
    # for today "weather" has what fell so far; "forecast" has what is still expected
    expected = {f.get("date"): num(f.get("snow")) for f in raw["forecast"] or []}
    for row in raw["weather"] or []:
        wind = row.get("wind") or {}
        days.append(
            {
                "date": row.get("reportedDate"),
                "snow": num(row.get("snowfall")),
                "hi": num(row.get("tempHigh")),
                "lo": num(row.get("tempLow")),
                "sky": row.get("type"),
                "gust": num(wind.get("gusts"), 3.6),
                "ahead": bool(row.get("isForecast")),
                "expected": expected.get(row.get("reportedDate")),
            }
        )
    region = raw["region"] or {}
    return {
        "id": mountain,
        "name": raw["title"] or pretty(slug),
        "region": region.get("title") or "",
        "updated": raw["updatedAt"],
        "open": status.get("openFlag") == 1 if status.get("openFlag") is not None else None,
        "opening": status.get("openingDate"),
        "closing": status.get("closingDate"),
        "depth": depth,
        "new": {"d1": num(snow.get("last24")), "d2": num(snow.get("last48")), "d3": num(snow.get("last72"))},
        "season": None,
        "lifts": pair(raw["lifts"]),
        "runs": pair(raw["runs"]),
        "acres": pair((raw["terrain"] or {}).get("acres")),
        "days": days,
        "zones": [],
        "lift_list": [],
        "roads": [],
        "surface": None,
        "words": None,
        "link": f"{SITE}/{mountain}/skireport",
        "source": "OnTheSnow",
    }


def add_feed(report: dict[str, Any], feed: dict[str, Any]) -> None:
    """Add what the resort itself publishes; its own depth and lift counts win."""
    snow = feed.get("SnowReport") or {}
    if not feed.get("OperatingStatus") or not snow:
        return
    areas = {"base": "BaseArea", "mid": "MidMountainArea", "summit": "SummitArea"}
    depth = {k: num((snow.get(a) or {}).get("BaseCm")) or None for k, a in areas.items()}
    if any(depth.values()):
        report["depth"] = depth
    report["season"] = num(snow.get("SeasonTotalCm")) or None
    for key, name in (("lifts", "Lifts"), ("runs", "Trails")):
        if total := snow.get(f"Total{name}"):
            report[key] = {"open": snow.get(f"TotalOpen{name}"), "total": total}
    surface = snow.get("BaseConditions")
    report["surface"] = surface if surface not in (None, "", "--") else None
    report["words"] = text(snow.get("Report"))
    for zone in (feed.get("CurrentConditions") or {}).values():
        if isinstance(zone, dict) and num(zone.get("TemperatureC")) is not None:
            report["zones"].append(
                {
                    "name": text(zone.get("Name")) or "Mountain",
                    "temp": num(zone.get("TemperatureC")),
                    "temp_f": num(zone.get("TemperatureF")),
                    "sky": None if zone.get("Skies") == "Unknown" else text(zone.get("Skies")),
                    "wind": num(zone.get("WindStrengthKph")),
                    "gust": num(zone.get("WindGustsKph")),
                }
            )
    for area in feed.get("MountainAreas") or []:
        for lift in area.get("Lifts") or []:
            wait = num(lift.get("WaitTime"))
            report["lift_list"].append(
                {
                    "name": text(lift.get("Name")) or "Lift",
                    "area": text(area.get("Name")) or "",
                    "status": text(lift.get("Status")) or "Unknown",
                    "wait": wait if wait and wait > 0 else None,
                }
            )
    for road in feed.get("Roads") or []:
        report["roads"].append(
            {
                "name": text(road.get("Name")) or "Road",
                "status": text(road.get("Status")) or "Unknown",
                "chains": str(road.get("ChainsRequired")).lower() not in ("no", "--", "none", "", "false"),
            }
        )
    report["updated"] = max(
        (t for t in (report["updated"], snow.get("LastUpdate")) if t and dt_util.parse_datetime(t)),
        key=lambda t: dt_util.parse_datetime(t).timestamp(),
        default=None,
    )
    report["source"] = "the resort and OnTheSnow"


def pretty(slug: str) -> str:
    """Make a readable name from the web address."""
    return slug.replace("-", " ").title()


def words_of(value: str) -> list[str]:
    """Split into lower-case words, without punctuation."""
    return re.sub(r"[^a-z0-9]+", " ", value.lower().replace("'", "")).split()


def match(query: str, mountains: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Find mountains by name, best first. Every telling word must occur."""
    asked = words_of(query)
    needed = [w for w in asked if w not in SMALL] or asked
    found = []
    for order, row in enumerate(mountains):
        also = words_of(ALSO.get(row["id"], ""))
        name = words_of(f"{row['name']} {row['id'].split('/')[1]}") + also
        place = words_of(f"{row.get('region', '')} {row['id'].split('/')[0]}")
        if not needed or not all(any(n.startswith(w) for n in name + place) for w in needed):
            continue
        hits = sum(w in name for w in asked) + any(n.startswith(needed[0]) for n in name[:1])
        hits += 2 if also and all(w in also for w in needed) else 0
        found.append((-hits, len(set(name)), order, row))
    return [f[3] for f in sorted(found, key=lambda f: f[:3])]


class Snow:
    """The family's mountains and their latest reports."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Start empty."""
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, 1, "wall_snow")
        self.mountains: list[dict[str, Any]] = []
        self.reports: dict[str, dict[str, Any]] = {}
        self.errors: dict[str, str] = {}  # only for mountains without any report
        self._tried: dict[str, float] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._all: tuple[float, list[dict[str, Any]]] = (0, [])
        self._listeners: set[CALLBACK_TYPE] = set()

    async def async_load(self) -> None:
        """Read the family's list."""
        self.mountains = (await self._store.async_load() or {}).get("mountains", [])

    @callback
    def tell(self) -> None:
        """Update every open screen."""
        for listener in list(self._listeners):
            listener()

    @callback
    def subscribe(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Call the listener after every change."""
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    @callback
    def save(self) -> None:
        """Keep the list and tell the screens."""
        self._store.async_delay_save(lambda: {"mountains": self.mountains}, 1)
        self.tell()

    async def _get(self, url: str) -> str:
        session = async_get_clientsession(self.hass)
        async with session.get(url, timeout=TIMEOUT, headers=HEADERS) as response:
            response.raise_for_status()
            return await response.text()

    async def async_all(self) -> list[dict[str, Any]]:
        """Every mountain that can be added (refreshed weekly)."""
        at, rows = self._all
        if not rows or time.time() - at > LIST_FRESH:
            page = await self._get(f"{SITE}/sitemap_website.xml")
            ids = sorted(set(re.findall(rf"<loc>{SITE}/([a-z0-9-]+/[a-z0-9-]+)/skireport</loc>", page)))
            if ids:
                rows = [
                    {"id": i, "name": pretty(i.split("/")[1]), "region": pretty(i.split("/")[0])} for i in ids
                ]
                self._all = (time.time(), rows)
        return rows

    async def async_report(self, mountain: str) -> dict[str, Any]:
        """Return a report, read again when it is older than half an hour."""
        async with self._locks.setdefault(mountain, asyncio.Lock()):
            report = self.reports.get(mountain)
            if report and time.time() - self._tried.get(mountain, 0) < FRESH:
                return report
            self._tried[mountain] = time.time()
            try:
                page = await self._get(f"{SITE}/{mountain}/skireport")
                new = await self.hass.async_add_executor_job(parse_page, page, mountain)
            except (aiohttp.ClientError, TimeoutError, SnowError, ValueError, LookupError, TypeError, AttributeError) as err:
                _LOGGER.warning("No snow report for %s: %r", mountain, err)
                self._tried[mountain] = time.time() - FRESH + 120  # try again in two minutes
                if report:
                    report["stale"] = True
                    return report
                raise SnowError("The snow report could not be read right now") from err
            if feed_id := FEEDS.get(mountain):
                try:
                    feed = json.loads(await self._get(f"https://mtnpowder.com/feed?resortId={feed_id}"))
                    rich = json.loads(json.dumps(new))
                    add_feed(rich, feed)
                    new = rich
                except (aiohttp.ClientError, TimeoutError, ValueError, LookupError, TypeError, AttributeError) as err:
                    _LOGGER.info("No resort feed for %s: %r", mountain, err)
            new["fetched"] = time.time()
            self.reports[mountain] = new
            self.errors.pop(mountain, None)
            return new

    async def async_refresh(self) -> None:
        """Bring the family's mountains up to date, two at a time."""
        gate = asyncio.Semaphore(2)

        async def one(mountain: str) -> None:
            if self.reports.get(mountain) and time.time() - self._tried.get(mountain, 0) < FRESH:
                return
            async with gate:
                try:
                    await self.async_report(mountain)
                except SnowError as err:
                    self.errors[mountain] = str(err)
                else:
                    self.tell()

        await asyncio.gather(*(one(m["id"]) for m in self.mountains))
        self.tell()

    async def async_add(self, mountain: str) -> None:
        """Add a mountain once its report has been read."""
        if any(m["id"] == mountain for m in self.mountains):
            return
        if len(self.mountains) >= LIMIT:
            raise SnowError(f"No more than {LIMIT} mountains")
        if not any(m["id"] == mountain for m in await self.async_all()):
            raise SnowError("Unknown mountain")
        report = await self.async_report(mountain)
        if not any(m["id"] == mountain for m in self.mountains):  # another screen was faster
            self.mountains.append({"id": mountain, "name": report["name"], "region": report["region"]})
        self.save()


def spoken(report: dict[str, Any], us: bool) -> dict[str, Any]:
    """Say a report in words, so the assistant has nothing to work out."""

    def depth(cm: float | None) -> str | None:
        if cm is None:
            return None
        value = cm / 2.54 if us else cm
        value = round(value) if value >= 3 or value == 0 else round(value, 1)
        return f"{value:g} {('inch' if value == 1 else 'inches') if us else 'cm'}"

    def temp(c: float) -> str:
        return f"{round(c * 9 / 5 + 32) if us else round(c)} degrees"

    def speed(kph: float) -> str:
        return f"{round(kph / 1.609)} mph" if us else f"{round(kph)} km/h"

    today = dt_util.now().date()
    out: dict[str, Any] = {"mountain": f"{report['name']}, {report['region']}".strip(", ")}
    updated = dt_util.parse_datetime(report["updated"]) if report["updated"] else None
    if updated:
        local = dt_util.as_local(updated)
        out["report_from"] = local.strftime("%A, %B %-d at %-I:%M %p")
        if (today - local.date()).days > 3:
            out["warning"] = "This report is several days old. Say so."
    if report.get("stale"):
        out["warning"] = "A newer report could not be read; this is the last one. Say so."
    opening = report["opening"] and date.fromisoformat(report["opening"][:10])
    if report["open"]:
        out["status"] = "Open"
    elif report["open"] is False:
        out["status"] = "Not open" + (
            f"; planned opening {opening.strftime('%B %-d')}" if opening and opening > today else ""
        )
    names = {"base": "at the base", "mid": "mid-mountain", "summit": "at the summit"}
    depths = [f"{depth(v)} {names[k]}" for k, v in report["depth"].items() if v is not None]
    out["snow_depth"] = ", ".join(depths) or "not reported"
    for key, name in (("d1", "new_snow_last_24_hours"), ("d2", "new_snow_last_48_hours"), ("d3", "new_snow_last_72_hours")):
        out[name] = depth(report["new"][key]) or "not reported"
    if report["season"]:
        out["season_total"] = depth(report["season"])
    for key in ("lifts", "runs"):
        row = report[key]
        if row["open"] is not None:
            out[f"{key}_open"] = f"{row['open']} of {row['total']}" if row["total"] else str(row["open"])
    if report["surface"]:
        out["surface"] = report["surface"]
    out["right_now"] = [
        f"{z['name']}: {temp(z['temp'])}"
        + (f", {z['sky'].lower()}" if z["sky"] else "")
        + (f", wind {speed(z['wind'])}" if z["wind"] is not None else "")
        + (f", gusts {speed(z['gust'])}" if z["gust"] else "")
        for z in report["zones"]
    ]
    out["forecast"] = []
    for row in report["days"]:
        when = date.fromisoformat(row["date"])
        if when < today:
            continue
        falls = row["snow"] if row["ahead"] else row["expected"]
        line = "Today and tonight" if when == today else when.strftime("%A, %B %-d")
        line += f": {depth(falls)} of new snow expected" if (falls or 0) >= 0.3 else ": no new snow"
        if row["hi"] is not None and row["lo"] is not None:
            line += f", high {temp(row['hi'])}, low {temp(row['lo'])}"
        out["forecast"].append(line)
    out["forecast"] = out["forecast"][:8]
    if report["roads"]:
        out["roads"] = [
            f"{r['name']}: {r['status'].lower()}" + (", chains required" if r["chains"] else "")
            for r in report["roads"]
        ]
    if report["words"]:
        out["resort_says"] = report["words"][:900]
    return {k: v for k, v in out.items() if v}


async def async_setup_snow(hass: HomeAssistant, domain: str) -> None:
    """Load the list, register the commands and the action for the assistant."""
    snow = Snow(hass)
    await snow.async_load()

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/subscribe"})
    @callback
    def ws_subscribe(hass, connection, msg) -> None:
        @callback
        def send() -> None:
            state = {"mountains": snow.mountains, "reports": snow.reports, "errors": snow.errors}
            connection.send_message(websocket_api.event_message(msg["id"], state))

        connection.subscriptions[msg["id"]] = snow.subscribe(send)
        connection.send_result(msg["id"])
        send()
        hass.async_create_task(snow.async_refresh())

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/refresh"})
    @websocket_api.async_response
    async def ws_refresh(hass, connection, msg) -> None:
        await snow.async_refresh()
        connection.send_result(msg["id"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/search", vol.Required("query"): str})
    @websocket_api.async_response
    async def ws_search(hass, connection, msg) -> None:
        try:
            rows = await snow.async_all()
        except (aiohttp.ClientError, TimeoutError):
            connection.send_error(msg["id"], "unavailable", "The list of mountains could not be read right now")
            return
        mine = {m["id"] for m in snow.mountains}
        found = match(msg["query"], rows)[:30]
        connection.send_result(msg["id"], [{**r, "added": r["id"] in mine} for r in found])

    @websocket_api.websocket_command(
        {vol.Required("type"): "wall_snow/add", vol.Required("mountain"): vol.Match(rf"^{ID.pattern}$")}
    )
    @websocket_api.async_response
    async def ws_add(hass, connection, msg) -> None:
        try:
            await snow.async_add(msg["mountain"])
        except SnowError as err:
            connection.send_error(msg["id"], "unavailable", str(err))
        except (aiohttp.ClientError, TimeoutError):
            connection.send_error(msg["id"], "unavailable", "The list of mountains could not be read right now")
        else:
            connection.send_result(msg["id"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/remove", vol.Required("mountain"): str})
    @callback
    def ws_remove(hass, connection, msg) -> None:
        snow.mountains = [m for m in snow.mountains if m["id"] != msg["mountain"]]
        snow.save()
        connection.send_result(msg["id"])

    @websocket_api.websocket_command(
        {
            vol.Required("type"): "wall_snow/move",
            vol.Required("mountain"): str,
            vol.Required("shift"): vol.In((-1, 1)),
        }
    )
    @callback
    def ws_move(hass, connection, msg) -> None:
        rows = snow.mountains
        at = next((i for i, m in enumerate(rows) if m["id"] == msg["mountain"]), None)
        to = None if at is None else at + msg["shift"]
        if to is not None and 0 <= to < len(rows):
            rows[at], rows[to] = rows[to], rows[at]
            snow.save()
        connection.send_result(msg["id"])

    for command in (ws_subscribe, ws_refresh, ws_search, ws_add, ws_remove, ws_move):
        websocket_api.async_register_command(hass, command)

    async def report(call: ServiceCall) -> dict[str, Any]:
        """Answer the assistant; the family's own mountains are matched first."""
        us, query = hass.config.units is US_CUSTOMARY_SYSTEM, call.data["mountain"]
        mine = [m["name"] for m in snow.mountains]
        if words_of(query) in ([], ["all"], ["saved"], ["my", "mountains"]):
            found = snow.mountains
            if not found:
                return {"error": "No mountains are saved yet. Ask which mountain they mean."}
        else:
            found = match(query, snow.mountains)[:1]
            if not found:
                try:
                    rows = match(query, await snow.async_all())
                except (aiohttp.ClientError, TimeoutError):
                    return {"error": "The snow reports cannot be reached right now."}
                if not rows:
                    return {"error": f"No mountain called {query} was found.", "saved_mountains": mine}
                found = rows[:1]
                others = [f"{r['name']} ({r['region']})" for r in rows[1:4]]
                try:
                    result = spoken(await snow.async_report(found[0]["id"]), us)
                except SnowError as err:
                    return {"error": str(err)}
                return {"reports": [result], **({"other_matches": others} if others else {})}
        results = []
        for row in found[:8]:
            try:
                said = spoken(await snow.async_report(row["id"]), us)
            except SnowError as err:
                said = {"mountain": row["name"], "error": str(err)}
            if len(found) > 1:  # a comparison: leave the long parts out
                said = {k: v for k, v in said.items() if k not in ("resort_says", "roads", "right_now")}
            results.append(said)
        return {"reports": results}

    hass.services.async_register(
        domain,
        "snow_report",
        report,
        schema=vol.Schema({vol.Required("mountain"): vol.All(str, vol.Length(max=80))}),
        supports_response=SupportsResponse.ONLY,
    )
