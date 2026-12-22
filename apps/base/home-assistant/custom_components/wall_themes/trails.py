"""Trail maps for the wall's Snow page.

Two kinds, both read only when somebody opens a mountain's map:
- **Our map**: runs and lifts from OpenStreetMap (ODbL, credited on the page). OpenSkiMap's
  search finds the ski area, its outline and the direction it is usually viewed from (uphill at the
  top, like a painted trail map); the Overpass API returns its runs and lifts. Kept for 30 days in
  .storage/wall_trails.<region>.<mountain> (never in git).
- **The resort's map**: the trail map the resort itself publishes, found on its website. Only the
  links are kept; the file is passed through to the wall when it is shown and never stored.
  Somebody picks which of the files found is the right one; the pick is remembered.

OpenSkiMap's own map tiles are not used: its site does not allow that.

WebSocket commands (any logged-in user): wall_snow/trails, wall_snow/trail_maps, wall_snow/trail_map_pick.
View: /api/wall_snow/map/<region>/<mountain>/<n> (signed path) streams one of the found files.
"""

from __future__ import annotations

import asyncio
import html
import logging
import math
import re
import time
from typing import Any
from urllib.parse import quote, urljoin, urlparse

import aiohttp
from aiohttp import web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store

_LOGGER = logging.getLogger(__name__)
SEARCH = "https://api.openskimap.org/search?query="
OVERPASS = (
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)  # public Overpass servers, tried in turn (the main one is often busy)
KEEP = 30 * 86400
WAITS = (0, 10, 20, 40, 80)  # seconds before each round of tries: the busy main server asks for doubling waits (about 2.5 minutes in all)
ON_WALL = 40  # seconds the wall waits for a map before it is told the map is still coming
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; family wall display)"}
OPEN = {"User-Agent": "family-wall-display/1.0 (Home Assistant, one household)"}  # OpenSkiMap and Overpass want an honest name
LIFTS = {"cable_car", "gondola", "mixed_lift", "chair_lift", "drag_lift", "t-bar", "j-bar", "platter", "rope_tow", "magic_carpet"}
MAX_FILE = 80 * 1024 * 1024
MAP_PAGE = re.compile(r"trail[-_ ]?maps?|piste[-_ ]?maps?|mountain[-_ ]?maps?|ski[-_ ]?maps?|pistenplan|plan[-_ ]des[-_ ]pistes|panorama[-_ ]?map", re.I)
FILE = re.compile(r"""["'(]([^"'()\s<>]+?\.(?:pdf|jpe?g|png|webp)(?:\?[^"'()\s<>]*)?)["')]""", re.I)
NOT_MAP = re.compile(r"shop|magnet|gaiter|blanket|banner|mob-|sub-|thumb|icon|logo|merch|poster|favicon|avatar|social|share|og-|sitemap|keychain|goggle|sock|sticker|mug|shirt|hoodie|tee-|ornament", re.I)
PLAIN = {"mountain", "mountains", "resort", "ski", "area", "the", "and", "de", "la", "le", "mount", "mt", "snow", "skiing", "station"}


class TrailError(Exception):
    """Shown on the wall as is."""


class Pending(TrailError):
    """The map is still being fetched in the background; the wall asks again shortly."""


def words(value: str) -> set[str]:
    return {w for w in re.split(r"[^a-z0-9]+", value.lower()) if w and w not in PLAIN}


def choose(found: list[dict[str, Any]], name: str, region: str) -> dict[str, Any] | None:
    """The ski area that is this mountain: same region, most name words in common, most runs."""
    want, best, score = words(name), None, 0.0
    for area in found:
        p = area.get("properties") or {}
        if p.get("type") != "skiArea":
            continue
        regions = {((pl.get("localized") or {}).get("en") or {}).get("region") or "" for pl in p.get("places") or []}
        same = bool(region) and any(region.lower() == r.lower() for r in regions)
        common = len(want & words(p.get("name") or "")) / max(1, len(want))
        runs = sum(v.get("count", 0) for v in ((((p.get("statistics") or {}).get("runs") or {}).get("byActivity") or {}).get("downhill") or {}).get("byDifficulty", {}).values())
        if not common or (region and regions - {""} and not same):
            continue
        s = common * 10 + (5 if same else 0) + min(runs, 500) / 500
        if s > score:
            best, score = area, s
    return best


def outline(geometry: dict[str, Any]) -> list[list[list[float]]]:
    """Outer rings of the ski area, if it has any."""
    if geometry.get("type") == "Polygon":
        return [geometry["coordinates"][0]]
    if geometry.get("type") == "MultiPolygon":
        return [p[0] for p in geometry["coordinates"]]
    return []


def inside(point: list[float], rings: list[list[list[float]]]) -> bool:
    x, y = point
    for ring in rings:
        hit = False
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                hit = not hit
        if hit:
            return True
    return False


def box(area: dict[str, Any]) -> tuple[float, float, float, float]:
    """South, west, north, east around the ski area."""
    rings = outline(area["geometry"])
    if rings:
        xs = [c[0] for r in rings for c in r]
        ys = [c[1] for r in rings for c in r]
        pad = 0.004
        return min(ys) - pad, min(xs) - pad, max(ys) + pad, max(xs) + pad
    hint = area["properties"].get("viewportHint") or {}
    lon, lat = hint.get("center") or area["geometry"]["coordinates"]
    r = max(1500.0, math.hypot(hint.get("rotatedWidthMeters") or 0, hint.get("rotatedHeightMeters") or 0) / 2 * 1.2)
    dy, dx = r / 110540, r / (111320 * math.cos(math.radians(lat)))
    return lat - dy, lon - dx, lat + dy, lon + dx


def thin(points: list[dict[str, float]]) -> list[float]:
    """Flat [lon, lat, lon, lat …] to 5 decimals (about 1 m), dropping points under 4 m apart."""
    out: list[float] = []
    last = None
    for i, p in enumerate(points):
        lon, lat = round(p["lon"], 5), round(p["lat"], 5)
        if last and i < len(points) - 1 and math.hypot((lon - last[0]) * 85000, (lat - last[1]) * 111000) < 4:
            continue
        out += [lon, lat]
        last = (lon, lat)
    return out


def shape(area: dict[str, Any], elements: list[dict[str, Any]]) -> dict[str, Any]:
    """What the page draws: runs [name, difficulty, closed, points] and lifts [name, kind, points]."""
    rings = outline(area["geometry"])
    p = area["properties"]
    runs, lifts = [], []
    for e in elements:
        t, g = e.get("tags") or {}, e.get("geometry") or []
        if len(g) < 2:
            continue
        if rings and not any(inside([q["lon"], q["lat"]], rings) for q in g[:: max(1, len(g) // 8)] + [g[-1]]):
            continue
        name = t.get("piste:name") or t.get("name") or ""
        if t.get("aerialway") in LIFTS:
            lifts.append([name, t["aerialway"], thin(g)])
        elif t.get("piste:type") == "downhill":
            shut = t.get("area") == "yes" or (g[0] == g[-1] and len(g) > 3)
            runs.append([name, t.get("piste:difficulty") or "unknown", shut, thin(g)])
    hint = p.get("viewportHint") or {}
    return {
        "area": {
            "name": p.get("name"),
            "convention": p.get("runConvention") or "north_america",
            "bearing": hint.get("bearing") or 0,
            "outline": [[[round(x, 5), round(y, 5)] for x, y in r] for r in rings],
            "website": (p.get("websites") or [None])[0],
        },
        "runs": runs,
        "lifts": lifts,
    }


def file_name(url: str) -> str:
    """A readable label from a file's name: '26-27_mmsa_trailmap_brochure_web.pdf' → 'Trailmap brochure'."""
    stem = urlparse(url).path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    parts = [w for w in re.split(r"[-_ ]+", stem) if w and not re.fullmatch(r"\d+(x\d+)?|v\d+|web|final|copy|rev|hires|lowres|\d+[a-z]?", w.lower())]
    label = " ".join(parts) or stem
    return (label[:1].upper() + label[1:])[:60]


def rank(url: str, name: str) -> float:
    """Higher for a file that looks like this mountain's current trail map."""
    low = urlparse(url).path.lower().rsplit("/", 1)[-1]
    s = 0.0
    if re.search(r"trail[-_ ]?map|piste[-_ ]?map|pistenplan|plan[-_ ]des[-_ ]pistes|winter[-_ ]?map|ski[-_ ]?map", low):
        s += 4
    elif re.search(r"map|piste|trail", low):
        s += 1
    s += 3 * len(words(name) & words(low))
    years = [int(y) for y in re.findall(r"(?<!\d)(20\d\d)(?!\d)", low)] + [2000 + int(y) for y in re.findall(r"(?<!\d)(\d\d)-\d\d(?!\d)", low)]
    if years:
        s += max(0, 3 - (time.gmtime().tm_year - max(years)))
    if re.search(r"school|beginner|uphill|summer|bike|golf|base[-_ ]?map|nordic|txc|xc|parking|village|adventure", low):
        s -= 2
    if low.endswith(".pdf"):
        s += 0.5
    elif low.endswith(".webp"):
        s -= 0.3
    if re.match(r"\d{2,4}-", low):  # a resized copy, like 959-trail-map.jpg
        s -= 0.2
    return s


async def find_maps(session: aiohttp.ClientSession, site: str, name: str) -> list[dict[str, str]]:
    """The trail map files a resort links from its own site, best first."""

    async def page(url: str) -> tuple[str, str]:
        async with session.get(url, headers={**HEADERS, "Accept": "text/html,*/*"}, timeout=aiohttp.ClientTimeout(total=25)) as r:
            r.raise_for_status()
            body = b""
            async for chunk in r.content.iter_chunked(65536):
                body += chunk
                if len(body) > 4_000_000:
                    break
            return str(r.url), body.decode("utf-8", "replace")

    def files(base: str, text: str) -> list[str]:
        text = text.replace("\\u0026", "&").replace("\\/", "/")
        out = []
        for m in FILE.finditer(text):
            u = urljoin(base, html.unescape(m.group(1)))
            leaf = urlparse(u).path.rsplit("/", 1)[-1]
            if u.startswith("http") and re.search(r"map|piste|plan", leaf, re.I) and not NOT_MAP.search(leaf):
                out.append(u)
        return out

    base, home = await page(site)
    pages = []
    for m in re.finditer(r"<a\b[^>]*href=[\"']([^\"'#]+)[\"'][^>]*>(.*?)</a>", home, re.I | re.S):
        u = urljoin(base, html.unescape(m.group(1)))
        if u.startswith("http") and (MAP_PAGE.search(u) or MAP_PAGE.search(re.sub(r"<[^>]+>", " ", m.group(2)))):
            pages.append(u)
    found = files(base, home)
    for u in list(dict.fromkeys(pages))[:4]:
        if re.search(r"\.(pdf|jpe?g|png|webp)(\?|$)", u, re.I):
            found.append(u)
            continue
        try:
            b, text = await page(u)
        except (aiohttp.ClientError, TimeoutError):
            continue
        found += files(b, text)
    seen, out = set(), []
    for u in sorted(dict.fromkeys(found), key=lambda u: -rank(u, name)):
        key = file_name(u).lower()
        if key in seen:
            continue
        seen.add(key)
        out.append({"url": u, "name": file_name(u), "kind": "pdf" if urlparse(u).path.lower().endswith(".pdf") else "image"})
    page_url = next(iter(dict.fromkeys(pages)), None)
    return out[:8] + ([{"url": page_url, "name": "The resort's map page", "kind": "page"}] if page_url and not out else [])


class Trails:
    """Each mountain's trail maps, read once and kept for a month."""

    def __init__(self, hass: HomeAssistant, snow) -> None:
        self.hass, self.snow = hass, snow
        self._stores: dict[str, Store] = {}
        self._cache: dict[str, dict[str, Any]] = {}
        self._jobs: dict[str, asyncio.Task] = {}

    def _store(self, mountain: str) -> Store:
        key = "wall_trails." + re.sub(r"[^a-z0-9-]+", ".", mountain)
        return self._stores.setdefault(mountain, Store(self.hass, 1, key))

    async def _load(self, mountain: str) -> dict[str, Any]:
        if mountain not in self._cache:
            self._cache[mountain] = await self._store(mountain).async_load() or {}
        return self._cache[mountain]

    def _save(self, mountain: str) -> None:
        self._store(mountain).async_delay_save(lambda: self._cache[mountain], 1)

    def _mountain(self, mountain: str) -> dict[str, Any]:
        m = next((m for m in self.snow.mountains if m["id"] == mountain), None)
        if m is None:
            raise TrailError("That mountain is not on the wall")
        return m

    async def _area(self, mountain: str) -> dict[str, Any]:
        m = self._mountain(mountain)
        session = async_get_clientsession(self.hass)
        region = (self.snow.reports.get(mountain) or {}).get("region") or m.get("region") or ""
        for query in dict.fromkeys((m["name"], re.sub(r"\b(ski area|ski resort|resort|mountain resort)\b", "", m["name"], flags=re.I).strip())):
            async with session.get(SEARCH + quote(query), headers=OPEN, timeout=aiohttp.ClientTimeout(total=25)) as r:
                r.raise_for_status()
                if area := choose(await r.json(), m["name"], region):
                    return area
        raise TrailError(f"No open map data found for {m['name']}")

    async def async_get(self, mountain: str, again: bool = False) -> dict[str, Any]:
        """A mountain's runs and lifts. A fetch runs in the background, so a busy map server costs the
        wall a short wait, not an error, and an old map stays up when a refresh fails."""
        data = await self._load(mountain)
        old = data.get("map")
        if old and not again and time.time() - old.get("fetched", 0) < KEEP:
            return old
        job = self._jobs.get(mountain)
        if job is None or job.done():
            job = self._jobs[mountain] = self.hass.async_create_background_task(self._fetch(mountain), f"wall_trails {mountain}")
            job.add_done_callback(lambda t: t.cancelled() or t.exception())  # nobody may be waiting for the end
        done, _ = await asyncio.wait({job}, timeout=ON_WALL)
        if job not in done:
            if old:
                return old
            raise Pending("The map server is busy. Still trying, the map will appear here by itself…")
        try:
            return job.result()
        except TrailError:
            if old:
                return old
            raise

    async def _fetch(self, mountain: str) -> dict[str, Any]:
        session = async_get_clientsession(self.hass)
        area = query = None
        for n, wait in enumerate(WAITS):
            if wait:
                await asyncio.sleep(wait)
            try:
                if area is None:
                    area = await self._area(mountain)  # a mountain OpenSkiMap does not know fails at once
                    south, west, north, east = box(area)
                    bb = f"{south:.5f},{west:.5f},{north:.5f},{east:.5f}"
                    query = f'[out:json][timeout:90];(way["piste:type"="downhill"]({bb});way[aerialway]({bb}););out tags geom qt;'
                for url in OVERPASS:
                    try:
                        async with session.post(url, data={"data": query}, headers=OPEN, timeout=aiohttp.ClientTimeout(total=120)) as r:
                            r.raise_for_status()
                            elements = (await r.json(content_type=None))["elements"]
                        break
                    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as err:
                        _LOGGER.info("Overpass %s (round %d): %r", url, n + 1, err)
                else:
                    continue
            except (aiohttp.ClientError, TimeoutError, ValueError) as err:
                _LOGGER.info("OpenSkiMap for %s (round %d): %r", mountain, n + 1, err)
                continue
            new = await self.hass.async_add_executor_job(shape, area, elements)
            new["fetched"] = time.time()
            (await self._load(mountain))["map"] = new
            self._save(mountain)
            return new
        _LOGGER.warning("No trail map data for %s after %d rounds of tries", mountain, len(WAITS))
        raise TrailError("The map data could not be read right now")

    async def async_maps(self, mountain: str, again: bool = False) -> dict[str, Any]:
        """The resort's own trail maps, found on its website (links only)."""
        data = await self._load(mountain)
        found = data.get("files")
        if found is None or again or time.time() - found.get("fetched", 0) > KEEP:
            m = self._mountain(mountain)
            site = (data.get("map") or {}).get("area", {}).get("website")
            if not site:
                try:
                    site = (await self.async_get(mountain))["area"]["website"]
                except TrailError:
                    site = None
            if not site:
                return {"files": [], "pick": None, "site": None}
            try:
                files = await find_maps(async_get_clientsession(self.hass), site, m["name"])
            except (aiohttp.ClientError, TimeoutError, ValueError) as err:
                _LOGGER.info("No trail map list for %s: %r", mountain, err)
                files = (found or {}).get("files", [])
            found = {"files": files, "site": site, "fetched": time.time(), "pick": (found or {}).get("pick")}
            if found["pick"] is not None and found["pick"] >= len(files):
                found["pick"] = None
            data["files"] = found
            self._save(mountain)
        return found

    async def async_pick(self, mountain: str, n: int) -> None:
        found = await self.async_maps(mountain)
        if not 0 <= n < len(found["files"]):
            raise TrailError("No such map")
        found["pick"] = n
        self._save(mountain)


class MapView(HomeAssistantView):
    """Pass one of a resort's trail map files through to the wall (not stored)."""

    url = "/api/wall_snow/map/{region}/{slug}/{n}"
    name = "api:wall_snow:map"
    requires_auth = True

    def __init__(self, trails: Trails) -> None:
        self.trails = trails

    async def get(self, request: web.Request, region: str, slug: str, n: str) -> web.StreamResponse:
        found = (await self.trails._load(f"{region}/{slug}")).get("files") or {}
        files = found.get("files") or []
        if not n.isdigit() or int(n) >= len(files) or files[int(n)]["kind"] == "page":
            return web.Response(status=404)
        session = async_get_clientsession(self.trails.hass)
        try:
            async with session.get(files[int(n)]["url"], headers=HEADERS, timeout=aiohttp.ClientTimeout(total=120)) as r:
                if r.status != 200:
                    return web.Response(status=502)
                out = web.StreamResponse(headers={"Content-Type": r.headers.get("Content-Type", "application/octet-stream"), "Cache-Control": "private, max-age=86400"})
                await out.prepare(request)
                sent = 0
                async for chunk in r.content.iter_chunked(65536):
                    sent += len(chunk)
                    if sent > MAX_FILE:
                        break
                    await out.write(chunk)
                await out.write_eof()
                return out
        except (aiohttp.ClientError, TimeoutError):
            return web.Response(status=502)


def async_setup_trails(hass: HomeAssistant, snow) -> None:
    trails = Trails(hass, snow)
    hass.http.register_view(MapView(trails))

    async def answer(connection, msg, job) -> None:
        try:
            connection.send_result(msg["id"], await job)
        except TrailError as err:
            connection.send_error(msg["id"], "pending" if isinstance(err, Pending) else "unavailable", str(err))
        except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as err:
            _LOGGER.warning("Trail map for %s: %r", msg.get("mountain"), err)
            connection.send_error(msg["id"], "unavailable", "The map could not be read right now")

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/trails", vol.Required("mountain"): str, vol.Optional("again", default=False): bool})
    @websocket_api.async_response
    async def ws_trails(hass, connection, msg) -> None:
        await answer(connection, msg, trails.async_get(msg["mountain"], msg["again"]))

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/trail_maps", vol.Required("mountain"): str, vol.Optional("again", default=False): bool})
    @websocket_api.async_response
    async def ws_maps(hass, connection, msg) -> None:
        async def job():
            found = await trails.async_maps(msg["mountain"], msg["again"])
            return {"site": found.get("site"), "pick": found.get("pick"), "files": [{"name": f["name"], "kind": f["kind"], "url": f["url"] if f["kind"] == "page" else None} for f in found.get("files", [])]}

        await answer(connection, msg, job())

    @websocket_api.websocket_command({vol.Required("type"): "wall_snow/trail_map_pick", vol.Required("mountain"): str, vol.Required("n"): int})
    @websocket_api.async_response
    async def ws_pick(hass, connection, msg) -> None:
        async def job():
            await trails.async_pick(msg["mountain"], msg["n"])

        await answer(connection, msg, job())

    for command in (ws_trails, ws_maps, ws_pick):
        websocket_api.async_register_command(hass, command)
