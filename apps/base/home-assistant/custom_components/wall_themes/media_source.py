"""Photos for the family wall's slideshow: the Immich albums the family picked, as one media source.

WallPanel shows media-source://wall_themes (every picked album, read recursively). The albums are
the ones Home Assistant's Immich integration can see (the wall's own Immich user, so: albums shared
with it); the choice is made on the wall (Themes panel) and kept in .storage/wall_photos. Nothing
picked yet = every album.

Apple's HEIC photos (and other formats browsers cannot show) resolve to Immich's JPEG preview,
through the Immich integration's own /immich/... view; photos browsers can show, and videos, keep
the Immich integration's full-size address. No Immich key or address reaches the browser.

WebSocket commands (any logged-in user): wall_photos/albums, wall_photos/set (needs the wall PIN).

The Home page's custom background is one photo from those albums, kept in the same store:
wall_photos/photos {album} lists an album's photos for the picker, wall_photos/background reads the choice,
wall_photos/background_set {photo: "<uid>|<asset>" or null} changes it (wall PIN; null = the theme's own).
The browser draws Immich's JPEG preview of it through /immich/<uid>/<asset>/preview/image/jpeg.
"""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.components import media_source, websocket_api
from homeassistant.components.media_player import BrowseError, MediaClass
from homeassistant.components.media_source import BrowseMediaSource, MediaSource, MediaSourceItem, PlayMedia, Unresolvable
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

from .admin import allowed

_LOGGER = logging.getLogger(__name__)
DOMAIN = "wall_themes"
IMMICH = "media-source://immich/"
SHOWN = ("image/jpeg", "image/png", "image/webp", "image/gif", "image/avif")    # what any browser can draw
DATA = "wall_photos"


async def async_get_media_source(hass: HomeAssistant) -> MediaSource:
    """Media source platform: called by Home Assistant's media_source integration."""
    return WallPhotos(hass, await _picks(hass))


async def _picks(hass: HomeAssistant) -> Picks:
    if DATA not in hass.data:
        picks = Picks(hass)
        await picks.async_load()
        hass.data[DATA] = picks
    return hass.data[DATA]


class Picks:
    """The family's chosen albums, as "<immich entry unique id>|<album id>"."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store[dict[str, Any]] = Store(hass, 1, "wall_photos")
        self.albums: list[str] = []
        self.background: str | None = None                   # "<immich entry unique id>|<asset id>"

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self.albums, self.background = data.get("albums", []), data.get("background")

    def _save(self) -> None:
        self._store.async_delay_save(lambda: {"albums": self.albums, "background": self.background}, 1)

    @callback
    def set(self, albums: list[str]) -> None:
        self.albums = albums
        self._save()

    @callback
    def set_background(self, photo: str | None) -> None:
        self.background = photo
        self._save()


async def all_albums(hass: HomeAssistant) -> list[BrowseMediaSource]:
    """Every album each Immich entry can see; identifiers stay Immich's ("<uid>|albums|<album id>")."""
    found: list[BrowseMediaSource] = []
    for entry in hass.config_entries.async_loaded_entries("immich"):
        try:
            top = await media_source.async_browse_media(hass, f"{IMMICH}{entry.unique_id}|albums")
        except BrowseError as err:
            _LOGGER.warning("Immich albums not readable: %s", err)
            continue
        found += [c for c in top.children or [] if c.can_expand]
    return found


def _key(identifier: str) -> str:
    parts = identifier.split("|")
    return f"{parts[0]}|{parts[2]}" if len(parts) >= 3 else identifier


class WallPhotos(MediaSource):
    """media-source://wall_themes: the picked albums; inside, Immich's own items under our domain."""

    name = "Family wall photos"

    def __init__(self, hass: HomeAssistant, picks: Picks) -> None:
        super().__init__(DOMAIN)
        self.hass = hass
        self.picks = picks

    async def async_resolve_media(self, item: MediaSourceItem) -> PlayMedia:
        parts = (item.identifier or "").split("|")
        if len(parts) < 6:
            raise Unresolvable(f"Not a photo: {item.identifier}")
        uid, asset, mime = parts[0], parts[3], parts[5]
        if mime.startswith("image/") and mime not in SHOWN:
            return PlayMedia(f"/immich/{uid}/{asset}/preview/image/jpeg", "image/jpeg")
        return await media_source.async_resolve_media(self.hass, f"{IMMICH}{item.identifier}", None)

    async def async_browse_media(self, item: MediaSourceItem) -> BrowseMediaSource:
        if item.identifier:                                    # one album: Immich's items, re-addressed to us
            inner = await media_source.async_browse_media(self.hass, f"{IMMICH}{item.identifier}")
            children = [self._ours(c) for c in inner.children or [] if not c.can_expand]
            return self._dir(item.identifier, inner.title, children)
        albums = await all_albums(self.hass)
        if self.picks.albums:
            albums = [a for a in albums if _key(a.identifier) in self.picks.albums] or albums
        return self._dir("", self.name, [self._dir(a.identifier, a.title, None, a.thumbnail) for a in albums])

    @staticmethod
    def _dir(identifier: str, title: str, children: list[BrowseMediaSource] | None, thumbnail: str | None = None) -> BrowseMediaSource:
        return BrowseMediaSource(domain=DOMAIN, identifier=identifier or None, media_class=MediaClass.DIRECTORY, media_content_type=MediaClass.IMAGE,
                                 title=title, can_play=False, can_expand=True, children=children, thumbnail=thumbnail)

    @staticmethod
    def _ours(c: BrowseMediaSource) -> BrowseMediaSource:
        return BrowseMediaSource(domain=DOMAIN, identifier=c.identifier, media_class=c.media_class, media_content_type=c.media_content_type,
                                 title=c.title, can_play=c.can_play, can_expand=False, thumbnail=c.thumbnail)


async def async_setup_photos(hass: HomeAssistant) -> None:
    """The album list and the choice, for the wall's Themes panel."""
    picks = await _picks(hass)

    @websocket_api.websocket_command({vol.Required("type"): "wall_photos/albums"})
    @websocket_api.async_response
    async def ws_albums(hass, connection, msg) -> None:
        albums = await all_albums(hass)
        on = set(picks.albums) or {_key(a.identifier) for a in albums}
        connection.send_result(msg["id"], [{"id": _key(a.identifier), "name": a.title, "on": _key(a.identifier) in on} for a in albums])

    @websocket_api.websocket_command({vol.Required("type"): "wall_photos/set", vol.Required("albums"): [str]})
    @callback
    def ws_set(hass, connection, msg) -> None:
        if not allowed(hass, connection, msg["id"]):
            return
        picks.set(msg["albums"])
        connection.send_result(msg["id"])

    @websocket_api.websocket_command({vol.Required("type"): "wall_photos/photos", vol.Required("album"): str})
    @websocket_api.async_response
    async def ws_photos(hass, connection, msg) -> None:
        uid, _, album = msg["album"].partition("|")
        try:
            inner = await media_source.async_browse_media(hass, f"{IMMICH}{uid}|albums|{album}")
        except BrowseError as err:
            connection.send_error(msg["id"], "not_found", str(err))
            return
        out = []
        for c in inner.children or []:
            parts = c.identifier.split("|")
            if len(parts) >= 6 and parts[5].startswith("image/"):
                out.append({"id": f"{parts[0]}|{parts[3]}", "name": parts[4]})
        connection.send_result(msg["id"], out)

    @websocket_api.websocket_command({vol.Required("type"): "wall_photos/background"})
    @callback
    def ws_background(hass, connection, msg) -> None:
        connection.send_result(msg["id"], {"photo": picks.background})

    @websocket_api.websocket_command({vol.Required("type"): "wall_photos/background_set", vol.Required("photo"): vol.Any(None, vol.Match(r"^[\w-]+\|[\w-]+$"))})
    @callback
    def ws_background_set(hass, connection, msg) -> None:
        if not allowed(hass, connection, msg["id"]):
            return
        picks.set_background(msg["photo"])
        connection.send_result(msg["id"])

    for command in (ws_albums, ws_set, ws_photos, ws_background, ws_background_set):
        websocket_api.async_register_command(hass, command)
