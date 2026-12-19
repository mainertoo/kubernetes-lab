"""House map: serves the touch map card and, behind HA's login, its private pictures.

- /house_map/house-map-card.js   the dashboard card (generic code, no house data)
- /api/house_map/<file>          floor plan pictures and house.json from /config/house_map,
                                 only for logged-in users (unlike /local, which is public)

This repo is PUBLIC: the floor plan, pictures and device list live only on the HA
config PVC (backed up by kopiur), never in git.

Git-managed: shipped as the `home-assistant-cc-house-map` ConfigMap, mounted read-only
at /config/custom_components/house_map; loaded by packages/house_map.yaml.
"""

from __future__ import annotations

from pathlib import Path
import re

from aiohttp import web

from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.core import HomeAssistant

DOMAIN = "house_map"
SAFE_NAME = re.compile(r"[a-z0-9_]+\.(json|jpg)")


class HouseMapView(HomeAssistantView):
    """Serve one file from /config/house_map to a logged-in user."""

    url = "/api/house_map/{filename}"
    name = "api:house_map"
    requires_auth = True

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        self._hass = hass
        self._root = root

    async def get(self, request: web.Request, filename: str) -> web.StreamResponse:
        """Return the file, or 404 for anything that is not a plain picture/JSON name."""
        if not SAFE_NAME.fullmatch(filename):
            raise web.HTTPNotFound
        path = self._root / filename
        if not await self._hass.async_add_executor_job(path.is_file):
            raise web.HTTPNotFound
        return web.FileResponse(path, headers={"Cache-Control": "private, no-cache"})


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Register the card file and the authenticated picture view."""
    card = Path(__file__).parent / "house-map-card.js"
    await hass.http.async_register_static_paths(
        [StaticPathConfig("/house_map/house-map-card.js", str(card), False)]
    )
    hass.http.register_view(HouseMapView(hass, Path(hass.config.path("house_map"))))
    return True
