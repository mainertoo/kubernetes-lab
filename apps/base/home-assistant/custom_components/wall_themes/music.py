"""Song lists and an editable queue for the wall's Music page.

Home Assistant's Music Assistant actions can start music and read a queue, but cannot list the
songs of a playlist or album, reorder a queue, or say where a queued song came from. These
commands use the connection the music_assistant integration already has.

WebSocket commands (any logged-in user): wall_music/tracks, wall_music/queue, wall_music/edit.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv, entity_registry as er

MA = "music_assistant"
MAX_TRACKS = 500
PAGE = 100


def _client(hass: HomeAssistant, entry_id: str | None) -> Any:
    entry = hass.config_entries.async_get_entry(entry_id) if entry_id else None
    if entry is None or entry.domain != MA or entry.state is not ConfigEntryState.LOADED:
        raise HomeAssistantError("Music Assistant is not connected")
    return entry.runtime_data.mass


def _queue(hass: HomeAssistant, entity_id: str) -> tuple[Any, str]:
    """Return the client and the id of the queue this player is playing from."""
    entity = er.async_get(hass).async_get(entity_id)
    if entity is None or entity.platform != MA:
        raise HomeAssistantError("Not a Music Assistant player")
    state = hass.states.get(entity_id)
    queue_id = state and state.attributes.get("active_queue")
    if not queue_id:
        raise HomeAssistantError("This room has no queue right now")
    return _client(hass, entity.config_entry_id), queue_id


def _row(mass: Any, item: Any) -> dict[str, Any]:
    """Describe one song in a few plain fields."""
    album = getattr(item, "album", None)
    kind = getattr(item, "media_type", None)
    return {
        "uri": item.uri,
        "name": item.name,
        "media_type": getattr(kind, "value", kind),
        "artist": ", ".join(a.name for a in getattr(item, "artists", None) or []),
        "album": album.name if album else "",
        "duration": getattr(item, "duration", None) or 0,
        "image": mass.get_media_item_image_url(item),
    }


async def async_tracks(mass: Any, uri: str) -> dict[str, Any]:
    """List the songs of a playlist or album, or an artist's best-known songs."""
    item = await mass.music.get_item_by_uri(uri)
    kind = getattr(item.media_type, "value", item.media_type)
    if kind == "playlist":
        if getattr(item, "is_dynamic", False):
            return {"tracks": [], "dynamic": True, "more": False}
        rows = await mass.music.get_playlist_tracks(item.item_id, item.provider)
    elif kind == "album":
        rows = await mass.music.get_album_tracks(item.item_id, item.provider)
    elif kind == "artist":
        rows = await mass.music.top_tracks(item.item_id, item.provider)
        rows = rows or await mass.music.get_artist_tracks(item.item_id, item.provider)
    else:
        raise HomeAssistantError("This has no song list")
    return {
        "tracks": [_row(mass, r) for r in rows[:MAX_TRACKS]],
        "dynamic": False,
        "more": len(rows) > MAX_TRACKS,
    }


async def _items(mass: Any, queue_id: str, first: int) -> list[tuple[Any, bool]]:
    """Return queue items, each with whether Autoplay added it.

    Read raw: the client library in Home Assistant drops that flag.
    """
    from music_assistant_models.queue_item import QueueItem  # noqa: PLC0415 (MA is optional)

    raw = await mass.send_command("player_queues/items", queue_id=queue_id, limit=PAGE, offset=first)
    return [(QueueItem.from_dict(row), bool(row.get("added_by_autoplay"))) for row in raw]


async def async_queue(mass: Any, queue_id: str) -> dict[str, Any]:
    """Return what comes after the current song, and where each song came from."""
    queue = await mass.player_queues.get_active_queue(queue_id) or mass.player_queues.get(queue_id)
    if queue is None:
        return {"items": [], "total": 0, "autoplay": False, "sources": []}
    playing = getattr(queue.state, "value", queue.state) in ("playing", "paused")
    first = 0 if queue.ended or queue.current_index is None else queue.current_index + 1
    # the player already holds these, so Music Assistant refuses to move or remove them
    locked = queue.index_in_buffer if playing and queue.index_in_buffer is not None else -1
    items = await _items(mass, queue.queue_id, first)
    rows = []
    for index, (entry, auto) in enumerate(items, first):
        origin = entry.origin.container if entry.origin else None
        row = _row(mass, entry.media_item) if entry.media_item else {"name": entry.name}
        rows.append(
            {
                **row,
                "id": entry.queue_item_id,
                "locked": index <= locked,
                "from": origin.name if origin and not auto else None,
                "auto": auto,
                "image": row.get("image") or mass.get_media_item_image_url(entry),
            }
        )
    return {
        "items": rows,
        "total": max(0, queue.items - first),
        "autoplay": queue.autoplay_enabled,
        "sources": [s.name for s in queue.sources],
    }


async def async_edit(mass: Any, queue_id: str, msg: dict[str, Any]) -> None:
    """Change the queue."""
    queues, item = mass.player_queues, msg.get("item_id")
    action = msg["action"]
    if action in ("move", "next", "end", "remove", "play") and not item:
        raise HomeAssistantError("Which song?")
    if action == "move":
        if shift := msg.get("shift", 0):
            await queues.move_item(queue_id, item, shift)
    elif action == "next":
        await queues.move_next(queue_id, item)
    elif action == "end":
        await queues.move_item_end(queue_id, item)
    elif action == "remove":
        await queues.delete_item(queue_id, item)
    elif action == "play":
        await queues.play_index(queue_id, item)
    elif action == "autoplay":
        await queues.autoplay(queue_id, msg.get("on", False))


@callback
def async_setup_music(hass: HomeAssistant) -> None:
    """Register the commands."""

    @websocket_api.websocket_command(
        {
            vol.Required("type"): "wall_music/tracks",
            vol.Required("config_entry_id"): str,
            vol.Required("uri"): str,
        }
    )
    @websocket_api.async_response
    async def ws_tracks(hass, connection, msg) -> None:
        mass = _client(hass, msg["config_entry_id"])
        connection.send_result(msg["id"], await async_tracks(mass, msg["uri"]))

    @websocket_api.websocket_command(
        {vol.Required("type"): "wall_music/queue", vol.Required("entity_id"): cv.entity_id}
    )
    @websocket_api.async_response
    async def ws_queue(hass, connection, msg) -> None:
        connection.send_result(msg["id"], await async_queue(*_queue(hass, msg["entity_id"])))

    @websocket_api.websocket_command(
        {
            vol.Required("type"): "wall_music/edit",
            vol.Required("entity_id"): cv.entity_id,
            vol.Required("action"): vol.In(
                ("move", "next", "end", "remove", "play", "autoplay")
            ),
            vol.Optional("item_id"): str,
            vol.Optional("shift"): vol.All(int, vol.Range(-PAGE, PAGE)),
            vol.Optional("on"): bool,
        }
    )
    @websocket_api.async_response
    async def ws_edit(hass, connection, msg) -> None:
        mass, queue_id = _queue(hass, msg["entity_id"])
        await async_edit(mass, queue_id, msg)
        connection.send_result(msg["id"], await async_queue(mass, queue_id))

    for command in (ws_tracks, ws_queue, ws_edit):
        websocket_api.async_register_command(hass, command)
