"""Headlines for the wall's News page.

Feeds come in groups (tabs). The national, sports and tech feeds below are the defaults; the
family's own list, local feeds included, is kept in .storage (wall_news), never in git, and
is changed with wall_news/feeds/set. Every feed is read every 15 minutes.

Opening a story (wall_news/open) says whether the article's site lets the wall show it inside
the page (X-Frame-Options / CSP frame-ancestors, checked once a day per site) and returns a
QR code of its link, so it can be read on a phone. Only links from the current headlines can
be opened, so the API cannot be used to fetch other addresses.

WebSocket commands: wall_news/subscribe, wall_news/open {story} (any logged-in user);
wall_news/feeds/get, wall_news/feeds/set (admins).
"""

from __future__ import annotations

import asyncio
import calendar
from datetime import timedelta
import hashlib
import logging
import re
import time
from typing import Any
from urllib.parse import urlparse

import aiohttp
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

_LOGGER = logging.getLogger(__name__)
EVERY = timedelta(minutes=15)
PER_GROUP = 40
MAX_FEED = 4 * 1024 * 1024
FRAME_TTL = 86400
UA = "Mozilla/5.0 (X11; Linux) HomeAssistant-wall-news/1.0"
DEFAULT_GROUPS = [
    {"id": "local", "name": "Local", "feeds": []},
    {"id": "national", "name": "National", "feeds": [
        {"name": "NPR", "url": "https://feeds.npr.org/1001/rss.xml"},
        {"name": "BBC", "url": "https://feeds.bbci.co.uk/news/world/rss.xml"}]},
    {"id": "sports", "name": "Sports", "feeds": [{"name": "ESPN", "url": "https://www.espn.com/espn/rss/news"}]},
    {"id": "tech", "name": "Tech", "feeds": [
        {"name": "Ars Technica", "url": "https://feeds.arstechnica.com/arstechnica/index"},
        {"name": "The Verge", "url": "https://www.theverge.com/rss/index.xml"}]},
]
NEVER_FRAMED = {"news.google.com"}
URL = vol.All(str, vol.Match(r"^https?://"), vol.Length(max=500))
GROUPS = vol.All([vol.Schema({
    vol.Required("id"): vol.All(str, vol.Match(r"^[a-z0-9_-]{1,20}$")),
    vol.Required("name"): vol.All(str, vol.Length(min=1, max=30)),
    vol.Required("feeds"): [vol.Schema({vol.Required("name"): vol.All(str, vol.Length(max=40)), vol.Required("url"): URL})],
})], vol.Length(min=1, max=8))


def _text(html: str, limit: int) -> str:
    from bs4 import BeautifulSoup  # noqa: PLC0415  (bs4 ships with Home Assistant)
    text = BeautifulSoup(html or "", "html.parser").get_text(" ", strip=True)
    text = re.sub(r"\s+", " ", text)
    return text if len(text) <= limit else text[: limit - 1].rsplit(" ", 1)[0] + "…"


def _paragraphs(html: str, limit_words: int = 1500) -> list[str]:
    from bs4 import BeautifulSoup  # noqa: PLC0415
    out, words = [], 0
    for p in BeautifulSoup(html or "", "html.parser").find_all(["p", "li"]):
        t = re.sub(r"\s+", " ", p.get_text(" ", strip=True))
        if len(t) < 2:
            continue
        out.append(t)
        words += len(t.split())
        if words > limit_words:
            break
    return out


def _image(e: Any) -> str | None:
    for key in ("media_content", "media_thumbnail"):
        for m in e.get(key) or []:
            if str(m.get("url", "")).startswith("http") and m.get("medium", "image") == "image":
                return m["url"]
    for link in e.get("links") or []:
        if str(link.get("type", "")).startswith("image") and link.get("href"):
            return link["href"]
    html = (e.get("content") or [{}])[0].get("value", "") if e.get("content") else e.get("summary", "")
    m = re.search(r'<img[^>]+src="(https?://[^"]+)"', html or "")
    return m.group(1) if m else None


def _parse(raw: bytes, feed: dict[str, str]) -> list[dict[str, Any]]:
    import feedparser  # noqa: PLC0415  (ships with Home Assistant)
    items = []
    for e in feedparser.parse(raw).entries[:60]:
        link, title = e.get("link"), (e.get("title") or "").strip()
        if not link or not title or not str(link).startswith("http"):
            continue
        source = feed["name"]
        if urlparse(link).hostname == "news.google.com" and " - " in title:   # "Headline - Outlet"
            title, source = (part.strip() for part in title.rsplit(" - ", 1))
            if not title.strip("- "):                                   # an outlet name with no headline
                continue
        stamp = e.get("published_parsed") or e.get("updated_parsed")
        content = (e.get("content") or [{}])[0].get("value", "") if e.get("content") else ""
        summary = _text(e.get("summary") or content, 400)
        if summary.startswith(title[:40]) or summary in (source, feed["name"]):   # Google News "summaries" repeat the headline or outlet
            summary = ""
        items.append({
            "id": hashlib.sha1(link.encode()).hexdigest()[:16], "title": title, "link": link, "source": source,
            "ts": calendar.timegm(stamp) if stamp else None, "summary": summary,
            "text": _paragraphs(content) if content else [], "image": _image(e),
        })
    return items


class News:
    """Feeds, headlines and the screens watching them."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store: Store[dict[str, Any]] = Store(hass, 1, "wall_news")
        self.groups: list[dict[str, Any]] = DEFAULT_GROUPS
        self.items: dict[str, list[dict[str, Any]]] = {}
        self.by_id: dict[str, dict[str, Any]] = {}
        self.updated: float | None = None
        self.watchers: set[Any] = set()
        self.frames: dict[str, tuple[bool, float]] = {}
        self._lock = asyncio.Lock()

    async def load(self) -> None:
        saved = await self.store.async_load()
        if saved and saved.get("groups"):
            self.groups = saved["groups"]

    def snapshot(self) -> dict[str, Any]:
        return {"updated": self.updated, "groups": [
            {"id": g["id"], "name": g["name"], "items": [{k: v for k, v in i.items() if k != "text"} | {"has_text": bool(i["text"])}
                                                         for i in self.items.get(g["id"], [])]} for g in self.groups]}

    async def _fetch(self, feed: dict[str, str]) -> list[dict[str, Any]]:
        session = async_get_clientsession(self.hass)
        try:
            async with session.get(feed["url"], timeout=aiohttp.ClientTimeout(total=20), headers={"User-Agent": UA}) as r:
                if r.status != 200:
                    raise ValueError(f"HTTP {r.status}")
                raw = await r.content.read(MAX_FEED + 1)
            if len(raw) > MAX_FEED:
                raise ValueError("too large")
            return await self.hass.async_add_executor_job(_parse, raw, feed)
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            _LOGGER.info("News feed %s not read: %r", feed["name"], err)
            return []

    async def refresh(self, *_: Any) -> None:
        async with self._lock:
            items: dict[str, list[dict[str, Any]]] = {}
            for g in self.groups:
                lists = await asyncio.gather(*(self._fetch(f) for f in g["feeds"]))
                seen, merged = set(), []
                for i in sorted((i for lst in lists for i in lst), key=lambda i: i["ts"] or 0, reverse=True):
                    key = re.sub(r"\W+", "", i["title"].lower())[:60]
                    if key not in seen:
                        seen.add(key)
                        merged.append(i)
                items[g["id"]] = merged[:PER_GROUP]
            self.items, self.updated = items, time.time()
            self.by_id = {i["id"]: i for lst in items.values() for i in lst}
        self.push()

    @callback
    def push(self) -> None:
        snap = self.snapshot()
        for send in list(self.watchers):
            send(snap)

    async def frameable(self, link: str) -> bool:
        """Whether the article's site lets other pages show it (checked once a day per site)."""
        host = urlparse(link).hostname or ""
        if host in NEVER_FRAMED:
            return False
        cached = self.frames.get(host)
        if cached and time.time() - cached[1] < FRAME_TTL:
            return cached[0]
        ok = False
        try:
            session = async_get_clientsession(self.hass)
            async with session.get(link, timeout=aiohttp.ClientTimeout(total=10), headers={"User-Agent": UA}) as r:
                xfo = r.headers.get("X-Frame-Options", "").lower()
                csp = r.headers.get("Content-Security-Policy", "").lower()
                fa = re.search(r"frame-ancestors([^;]*)", csp)
                # headers only: a bot check may refuse this request (status) and still let the wall's browser in
                ok = not xfo and not (fa and "*" not in fa.group(1).split())
        except (aiohttp.ClientError, TimeoutError) as err:
            _LOGGER.info("News: could not check %s: %r", host, err)
        self.frames[host] = (ok, time.time())
        return ok


def _qr(link: str) -> str:
    import segno  # noqa: PLC0415  (ships with Home Assistant)
    return segno.make(link, error="m").svg_inline(scale=6, border=2, dark="#111", light="#fff", omitsize=True)


async def async_setup_news(hass: HomeAssistant) -> None:
    """Load the feed list, read the feeds now and every 15 minutes, register the commands."""
    news = News(hass)
    await news.load()
    hass.async_create_background_task(news.refresh(), "wall_news first read")
    async_track_time_interval(hass, news.refresh, EVERY)

    @websocket_api.websocket_command({vol.Required("type"): "wall_news/subscribe"})
    @callback
    def ws_subscribe(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        @callback
        def send(snap: dict[str, Any]) -> None:
            conn.send_message(websocket_api.event_message(msg["id"], snap))

        news.watchers.add(send)
        conn.subscriptions[msg["id"]] = lambda: news.watchers.discard(send)
        conn.send_result(msg["id"])
        send(news.snapshot())

    @websocket_api.websocket_command({vol.Required("type"): "wall_news/open", vol.Required("story"): str})   # "id" is the message's own number
    @websocket_api.async_response
    async def ws_open(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        item = news.by_id.get(msg["story"])
        if not item:
            conn.send_error(msg["id"], "not_found", "That story is no longer in the headlines")
            return
        frame, qr = await asyncio.gather(news.frameable(item["link"]), hass.async_add_executor_job(_qr, item["link"]))
        conn.send_result(msg["id"], {"frame": frame, "qr": qr, "text": item["text"]})

    @websocket_api.websocket_command({vol.Required("type"): "wall_news/feeds/get"})
    @websocket_api.require_admin
    @callback
    def ws_get(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        conn.send_result(msg["id"], {"groups": news.groups})

    @websocket_api.websocket_command({vol.Required("type"): "wall_news/feeds/set", vol.Required("groups"): GROUPS})
    @websocket_api.require_admin
    @websocket_api.async_response
    async def ws_set(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        news.groups = msg["groups"]
        await news.store.async_save({"groups": news.groups})
        conn.send_result(msg["id"], {"groups": news.groups})
        hass.async_create_background_task(news.refresh(), "wall_news refresh")

    for command in (ws_subscribe, ws_open, ws_get, ws_set):
        websocket_api.async_register_command(hass, command)
