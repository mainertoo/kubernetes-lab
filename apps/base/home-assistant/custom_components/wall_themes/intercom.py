"""Intercom for the family wall: say a typed message, or a recorded one, on the house speakers.

Recording uses the wall's voice satellite (a TECHO5 Echo Dot) as the microphone: an
`assist_satellite.ask_question` turn opens its microphone, and the device keeps that turn's audio
(TECHO5's "Recordings kept"), which its `<node>_recordings` and `<node>_turn_audio` actions hand
back as a WAV. A phone's browser can upload a recording instead (POST /api/wall_intercom/upload).

Playback goes through Music Assistant's announcements (music_assistant.play_announcement): a
chime, the message, and the music that was playing comes back. Each speaker is set to 90% for the
message (announce_volume) and returns to its own volume afterwards, unless the page says "as is". Typed messages are made with a
TTS engine first, so every room gets the same audio file.

WebSocket commands (any logged-in user):
- wall_intercom/rooms    the speakers it can use (every Music Assistant player)
- wall_intercom/record   record one message on the satellite; answers the clip's id and URL
- wall_intercom/send     play text or a clip on chosen speakers (all when none are named)
- wall_intercom/recent   the last messages sent
Action: wall_themes.broadcast (message, or record: true; optional speakers), for automations.

Clips live in /config/wall_intercom, newest 20 kept and none older than two days. They are
served only on signed URLs that expire after 15 minutes.
"""

from __future__ import annotations

import array
import asyncio
import base64
from datetime import timedelta
import io
import logging
import math
from pathlib import Path
import re
import secrets
import time
from typing import Any
import wave

from aiohttp import web
import voluptuous as vol

from homeassistant.components import media_source, websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.http.auth import async_sign_path
from homeassistant.components.tts import generate_media_source_id
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv, device_registry as dr, entity_registry as er
from homeassistant.helpers.network import get_url

_LOGGER = logging.getLogger(__name__)

SATELLITE = "assist_satellite.family_wall_voice_assist_satellite"
VOICES = {"spark": "tts.spark_kokoro", "piper": "tts.piper"}
CLIP_ID = re.compile(r"[a-f0-9]{16}")
TYPES = {"wav": "audio/wav", "webm": "audio/webm", "m4a": "audio/mp4", "ogg": "audio/ogg"}
KEEP, MAX_AGE, MAX_UPLOAD = 20, 2 * 86400, 4 * 1024 * 1024
URL_LIFE = timedelta(minutes=15)
TV_RE = re.compile(r"\bTV\b")   # device model or name of a TV or TV box (Apple TV 4K, Samsung QN90AA 75 TV)
LOUD = 90           # announcement volume (percent) unless told otherwise; None = each speaker as it is
QUIET_RMS = 200      # below this the Dot heard about nothing (a silent room measured ~110)

DATA = "wall_intercom"


def _node(satellite: str) -> str:
    """ESPHome node name of a TECHO5 satellite: its actions are esphome.<node>_<action>."""
    return satellite.split(".", 1)[1].removesuffix("_assist_satellite")


class Intercom:
    """Clips on disk plus the last few messages sent."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.dir = Path(hass.config.path("wall_intercom"))
        self.recent: list[dict[str, Any]] = []
        self.lock = asyncio.Lock()   # one recording at a time: there is one microphone

    # ---------- clips ----------
    def _tidy(self) -> None:
        self.dir.mkdir(exist_ok=True)
        files = sorted(self.dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
        for i, p in enumerate(files):
            if i >= KEEP or time.time() - p.stat().st_mtime > MAX_AGE:
                p.unlink(missing_ok=True)

    def _save(self, data: bytes, ext: str) -> str:
        self._tidy()
        cid = secrets.token_hex(8)
        (self.dir / f"{cid}.{ext}").write_bytes(data)
        return cid

    def path(self, cid: str) -> Path | None:
        if not CLIP_ID.fullmatch(cid or ""):
            return None
        return next((p for p in self.dir.glob(f"{cid}.*") if p.suffix[1:] in TYPES), None)

    async def save(self, data: bytes, ext: str) -> str:
        return await self.hass.async_add_executor_job(self._save, data, ext)

    def url(self, cid: str, ext: str = "wav", absolute: bool = True) -> str:
        path = async_sign_path(self.hass, f"/api/wall_intercom/clip/{cid}.{ext}", URL_LIFE, use_content_user=True)
        return f"{get_url(self.hass)}{path}" if absolute else path

    # ---------- speakers ----------
    @callback
    def rooms(self) -> list[dict[str, Any]]:
        """Every Music Assistant player, with its name and whether it is there now.

        TVs and TV boxes are left out: Music Assistant lists them as AirPlay speakers, and an
        announcement there takes over the box (2026-12-27: the family room Apple TV stopped the
        show, went to sleep and switched the TV off with it). A soundbar such as the Sonos Arc
        stays: Sonos plays announcements over the TV sound and carries on.
        """
        reg, devs = er.async_get(self.hass), dr.async_get(self.hass)
        out = []
        for ent in reg.entities.values():
            if ent.platform != "music_assistant" or ent.domain != "media_player" or ent.disabled_by:
                continue
            dev = devs.async_get(ent.device_id) if ent.device_id else None
            if dev and TV_RE.search(f"{dev.model or ''} {dev.name or ''}"):
                continue
            st = self.hass.states.get(ent.entity_id)
            out.append({
                "entity_id": ent.entity_id,
                "name": (st and st.name) or ent.name or ent.original_name or ent.entity_id,
                "available": bool(st and st.state not in ("unavailable", "unknown")),
            })
        return sorted(out, key=lambda r: r["name"].lower())

    # ---------- recording ----------
    async def _turn_ids(self, node: str) -> list[str]:
        r = await self.hass.services.async_call("esphome", f"{node}_recordings", {}, blocking=True, return_response=True)
        return list((r or {}).get("ids") or [])

    async def record(self, satellite: str = SATELLITE, prompt: str = "Go ahead.") -> dict[str, Any]:
        """Open the satellite's microphone for one message; return the clip."""
        node = _node(satellite)
        if not self.hass.services.has_service("esphome", f"{node}_turn_audio"):
            raise HomeAssistantError("This satellite can't hand back recordings (it isn't a TECHO5 device)")
        if self.lock.locked():
            raise HomeAssistantError("The microphone is already recording")
        async with self.lock:
            kept = f"number.{node}_assistant_1_recordings_kept"
            st = self.hass.states.get(kept)
            if st and st.state not in ("unavailable", "unknown") and float(st.state) < 1:
                # the device keeps no audio unless told to; two is enough for this
                await self.hass.services.async_call("number", "set_value", {"entity_id": kept, "value": 2}, blocking=True)
                await asyncio.sleep(1)
            before = set(await self._turn_ids(node))
            heard = ""
            try:
                async with asyncio.timeout(60):
                    r = await self.hass.services.async_call(
                        "assist_satellite", "ask_question",
                        {"entity_id": satellite, "question": prompt, "preannounce": False},
                        blocking=True, return_response=True)
                ans = (r or {}).get(satellite, r) or {}
                heard = (ans.get("sentence") or "").strip()
            except (HomeAssistantError, TimeoutError) as err:   # "no answer" = nothing transcribed; the audio may still be there
                _LOGGER.debug("intercom: ask_question ended with %s", err)
            new = []
            for _ in range(6):   # the device stores the clip a moment after the turn ends
                new = [i for i in await self._turn_ids(node) if i not in before]
                if new:
                    break
                await asyncio.sleep(0.5)
            if not new:
                raise HomeAssistantError("The microphone didn't record anything")
            pages, first = [], await self._audio(node, new[0], 0)
            pages.append(first["data"])
            for p in range(1, int(first.get("pages") or 1)):
                pages.append((await self._audio(node, new[0], p))["data"])
        raw = b"".join(base64.b64decode(p) for p in pages)
        seconds, rms = await self.hass.async_add_executor_job(_measure, raw)
        cid = await self.save(raw, "wav")
        return {"clip": cid, "ext": "wav", "seconds": seconds, "quiet": rms < QUIET_RMS, "heard": heard,
                "url": self.url(cid, "wav", absolute=False)}

    async def _audio(self, node: str, rid: str, page: int) -> dict[str, Any]:
        return await self.hass.services.async_call(
            "esphome", f"{node}_turn_audio", {"id": rid, "page": page}, blocking=True, return_response=True) or {}

    # ---------- playing ----------
    async def send(self, *, text: str = "", clip: str = "", targets: list[str] | None = None,
                   voice: str = "spark", chime: bool = True, volume: int | None = LOUD,
                   by: str = "") -> dict[str, Any]:
        rooms = {r["entity_id"]: r for r in self.rooms()}
        want = [t for t in (targets or [r for r, v in rooms.items() if v["available"]]) if t in rooms]
        if not want:
            raise HomeAssistantError("No speakers to play on")
        text = (text or "").strip()
        if clip:
            p = await self.hass.async_add_executor_job(self.path, clip)
            if p is None:
                raise HomeAssistantError("That recording has expired; record it again")
            url = self.url(clip, p.suffix[1:])
        elif text:
            engine = VOICES.get(voice, VOICES["spark"])
            if self.hass.states.get(engine) is None:
                engine = VOICES["piper"]
            media = await media_source.async_resolve_media(
                self.hass, generate_media_source_id(self.hass, text, engine=engine), None)
            url = media.url if media.url.startswith("http") else f"{get_url(self.hass)}{media.url}"
        else:
            raise HomeAssistantError("Nothing to say")
        data: dict[str, Any] = {"entity_id": want, "url": url, "use_pre_announce": chime}
        if volume:   # Music Assistant sets each speaker to this for the message, then puts its volume back
            data["announce_volume"] = volume
        await self.hass.services.async_call("music_assistant", "play_announcement", data, blocking=False)
        item = {"at": time.time(), "text": text, "clip": bool(clip), "rooms": [rooms[t]["name"] for t in want], "by": by}
        self.recent = [item, *self.recent][:8]
        self.hass.bus.async_fire("wall_intercom_sent", item)
        return item


def _measure(raw: bytes) -> tuple[float, float]:
    """Length and loudness of a 16-bit WAV."""
    try:
        w = wave.open(io.BytesIO(raw))
        frames = w.readframes(w.getnframes())
        a = array.array("h", frames[: len(frames) // 2 * 2])
        rms = math.sqrt(sum(x * x for x in a) / len(a)) if a else 0.0
        return round(w.getnframes() / (w.getframerate() or 16000), 1), rms
    except (wave.Error, EOFError):
        return 0.0, 0.0


class ClipView(HomeAssistantView):
    """Serve a clip; reached on a signed URL by the wall and by Music Assistant."""

    url = "/api/wall_intercom/clip/{name}"
    name = "api:wall_intercom:clip"
    requires_auth = True

    def __init__(self, ic: Intercom) -> None:
        self.ic = ic

    async def get(self, request: web.Request, name: str) -> web.StreamResponse:
        p = await self.ic.hass.async_add_executor_job(self.ic.path, name.split(".", 1)[0])
        if p is None:
            return web.Response(status=404)
        return web.FileResponse(p, headers={"Content-Type": TYPES[p.suffix[1:]], "Cache-Control": "no-store"})


class UploadView(HomeAssistantView):
    """Take a recording made in a phone's browser."""

    url = "/api/wall_intercom/upload"
    name = "api:wall_intercom:upload"
    requires_auth = True

    def __init__(self, ic: Intercom) -> None:
        self.ic = ic

    async def post(self, request: web.Request) -> web.Response:
        kind = (request.content_type or "").split(";")[0]
        ext = {"audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm", "audio/mp4": "m4a",
               "audio/aac": "m4a", "audio/ogg": "ogg"}.get(kind)
        if ext is None:
            return self.json_message(f"Unsupported audio type {kind}", 415)
        if (request.content_length or 0) > MAX_UPLOAD:
            return self.json_message("Recording too long", 413)
        data = await request.content.read(MAX_UPLOAD + 1)
        if len(data) > MAX_UPLOAD or len(data) < 500:
            return self.json_message("Recording too long or empty", 413)
        cid = await self.ic.save(data, ext)
        return self.json({"clip": cid, "ext": ext, "url": self.ic.url(cid, ext, absolute=False)})


def async_setup_intercom(hass: HomeAssistant, domain: str) -> None:
    ic = hass.data[DATA] = Intercom(hass)
    hass.http.register_view(ClipView(ic))
    hass.http.register_view(UploadView(ic))

    @websocket_api.websocket_command({vol.Required("type"): "wall_intercom/rooms"})
    @callback
    def ws_rooms(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict) -> None:
        conn.send_result(msg["id"], {"rooms": ic.rooms(), "satellite": SATELLITE if hass.states.get(SATELLITE) else None})

    @websocket_api.websocket_command({vol.Required("type"): "wall_intercom/recent"})
    @callback
    def ws_recent(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict) -> None:
        conn.send_result(msg["id"], {"recent": ic.recent})

    @websocket_api.websocket_command({vol.Required("type"): "wall_intercom/record",
                                      vol.Optional("satellite", default=SATELLITE): cv.entity_id})
    @websocket_api.async_response
    async def ws_record(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict) -> None:
        try:
            conn.send_result(msg["id"], await ic.record(msg["satellite"]))
        except HomeAssistantError as err:
            conn.send_error(msg["id"], "record_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "wall_intercom/send",
        vol.Optional("text", default=""): vol.All(str, vol.Length(max=400)),
        vol.Optional("clip", default=""): str,
        vol.Optional("targets"): [cv.entity_id],
        vol.Optional("voice", default="spark"): vol.In(list(VOICES)),
        vol.Optional("chime", default=True): bool,
        vol.Optional("volume", default=LOUD): vol.Any(None, vol.All(int, vol.Range(min=1, max=100))),
    })
    @websocket_api.async_response
    async def ws_send(hass: HomeAssistant, conn: websocket_api.ActiveConnection, msg: dict) -> None:
        user = conn.user and conn.user.name or ""
        try:
            conn.send_result(msg["id"], await ic.send(text=msg["text"], clip=msg["clip"], targets=msg.get("targets"),
                                                      voice=msg["voice"], chime=msg["chime"], volume=msg["volume"],
                                                      by=user))
        except HomeAssistantError as err:
            conn.send_error(msg["id"], "send_failed", str(err))

    for cmd in (ws_rooms, ws_recent, ws_record, ws_send):
        websocket_api.async_register_command(hass, cmd)

    async def broadcast(call: ServiceCall) -> ServiceResponse:
        clip = ""
        if call.data["record"]:
            clip = (await ic.record(call.data["satellite"], call.data["prompt"]))["clip"]
        elif not call.data.get("message"):
            raise HomeAssistantError("Give a message, or record: true")
        item = await ic.send(text=call.data.get("message", ""), clip=clip, targets=call.data.get("speakers"),
                             voice=call.data["voice"], chime=True, volume=call.data["volume"] or None, by="voice")
        return item if call.return_response else None

    hass.services.async_register(domain, "broadcast", broadcast, schema=vol.Schema({
        vol.Optional("message"): vol.All(cv.string, vol.Length(max=400)),
        vol.Optional("record", default=False): cv.boolean,
        vol.Optional("speakers"): cv.entity_ids,
        vol.Optional("satellite", default=SATELLITE): cv.entity_id,
        vol.Optional("prompt", default="Go ahead."): cv.string,
        vol.Optional("voice", default="spark"): vol.In(list(VOICES)),
        vol.Optional("volume", default=LOUD): vol.All(vol.Coerce(int), vol.Range(min=0, max=100)),
    }), supports_response=SupportsResponse.OPTIONAL)
