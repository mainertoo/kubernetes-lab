"""The wall whiteboard's storage: the current board and the saved drawings.

Files under /config/wall_whiteboard (on the config volume, so they are backed up with it):
- board.json            the board being drawn on: {w, h, dark, ops}
- history/<id>.json     a saved drawing: {id, ts, w, h, dark, ops, thumb}

A board is a list of drawing operations (strokes, text, clear), not a picture, so undo and
zoom stay sharp. The card (wall-whiteboard.js) saves the board a moment after each stroke.

HTTP API (any logged-in user):
  GET/PUT  /api/wall_whiteboard/board
  GET/POST /api/wall_whiteboard/history          list (newest first, with thumbnails) / save one
  GET/DELETE /api/wall_whiteboard/history/{id}
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
import re
import time
from typing import Any
from uuid import uuid4

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)
KEEP = 50  # saved drawings; the oldest go first
MAX_BYTES = 12 * 1024 * 1024
SAFE_ID = re.compile(r"[a-f0-9]{8,32}")
OP_TYPES = {"pen", "marker", "eraser", "text", "clear"}


def _write(path: Path, data: dict[str, Any]) -> None:
    """Write atomically, so a crash mid-save never leaves half a board."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def _read(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as err:
        _LOGGER.warning("Unreadable whiteboard file %s: %r", path, err)
        return None


def _board(body: Any) -> dict[str, Any]:
    """The parts of a posted board we keep; raises ValueError when it is not one."""
    if not isinstance(body, dict) or not isinstance(body.get("ops"), list):
        raise ValueError("not a board")
    for op in body["ops"]:
        if not isinstance(op, dict) or op.get("t") not in OP_TYPES:
            raise ValueError("bad operation")
    w, h = body.get("w"), body.get("h")
    if not all(isinstance(v, (int, float)) and 0 < v < 20000 for v in (w, h)):
        raise ValueError("bad size")
    return {"w": w, "h": h, "dark": bool(body.get("dark")), "ops": body["ops"]}


async def _json(request: web.Request) -> Any:
    if (request.content_length or 0) > MAX_BYTES:
        raise ValueError("too large")
    raw = await request.read()
    if len(raw) > MAX_BYTES:
        raise ValueError("too large")
    return json.loads(raw)


class BoardView(HomeAssistantView):
    """The board being drawn on."""

    url = "/api/wall_whiteboard/board"
    name = "api:wall_whiteboard:board"
    requires_auth = True

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        self._hass, self._file = hass, root / "board.json"

    async def get(self, request: web.Request) -> web.Response:
        return self.json(await self._hass.async_add_executor_job(_read, self._file) or {})

    async def put(self, request: web.Request) -> web.Response:
        try:
            board = _board(await _json(request))
        except ValueError as err:
            return self.json_message(f"Not saved: {err}", 400)
        board["saved"] = time.time()
        await self._hass.async_add_executor_job(_write, self._file, board)
        return self.json({"saved": board["saved"]})


def _list(folder: Path) -> list[dict[str, Any]]:
    items = []
    for path in folder.glob("*.json"):
        entry = _read(path)
        if entry:
            items.append({k: entry.get(k) for k in ("id", "ts", "thumb", "w", "h", "dark")})
    return sorted(items, key=lambda e: e.get("ts") or 0, reverse=True)


def _add(folder: Path, entry: dict[str, Any]) -> None:
    _write(folder / f"{entry['id']}.json", entry)
    old = sorted(folder.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)[KEEP:]
    for path in old:
        path.unlink(missing_ok=True)


class HistoryView(HomeAssistantView):
    """The saved drawings."""

    url = "/api/wall_whiteboard/history"
    name = "api:wall_whiteboard:history"
    requires_auth = True

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        self._hass, self._dir = hass, root / "history"

    async def get(self, request: web.Request) -> web.Response:
        return self.json(await self._hass.async_add_executor_job(_list, self._dir))

    async def post(self, request: web.Request) -> web.Response:
        try:
            body = await _json(request)
            entry = _board(body)
            thumb = body.get("thumb")
            if not (isinstance(thumb, str) and thumb.startswith("data:image/") and len(thumb) < 400_000):
                raise ValueError("bad thumbnail")
        except ValueError as err:
            return self.json_message(f"Not saved: {err}", 400)
        entry.update(id=uuid4().hex, ts=time.time(), thumb=thumb)
        await self._hass.async_add_executor_job(_add, self._dir, entry)
        return self.json({"id": entry["id"], "ts": entry["ts"]})


class HistoryItemView(HomeAssistantView):
    """One saved drawing."""

    url = "/api/wall_whiteboard/history/{item_id}"
    name = "api:wall_whiteboard:history:item"
    requires_auth = True

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        self._hass, self._dir = hass, root / "history"

    def _path(self, item_id: str) -> Path | None:
        return self._dir / f"{item_id}.json" if SAFE_ID.fullmatch(item_id) else None

    async def get(self, request: web.Request, item_id: str) -> web.Response:
        path = self._path(item_id)
        entry = path and await self._hass.async_add_executor_job(_read, path)
        return self.json(entry) if entry else self.json_message("No such drawing", 404)

    async def delete(self, request: web.Request, item_id: str) -> web.Response:
        path = self._path(item_id)
        if not path:
            return self.json_message("No such drawing", 404)
        await self._hass.async_add_executor_job(lambda: path.unlink(missing_ok=True))
        return self.json({"deleted": item_id})


def async_setup_whiteboard(hass: HomeAssistant) -> None:
    """Register the whiteboard's HTTP API."""
    root = Path(hass.config.path("wall_whiteboard"))
    for view in (BoardView, HistoryView, HistoryItemView):
        hass.http.register_view(view(hass, root))
