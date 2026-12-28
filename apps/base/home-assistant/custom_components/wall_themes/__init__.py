"""Wall themes: switchable looks for the family wall dashboard.

- /wall_themes/wall-themes.js   theme engine + the Family page's cards (dashboard resource)
- /wall_themes/wall-pages.js    Security, Weather and Music pages (dashboard resource)
- /wall_themes/wall-family.js   Day, Shopping, Meals, Sports and Chores pages (dashboard resource)
- /wall_themes/wall-time.js     Clock page, and the alarm that rings on any page (dashboard resource)
- /wall_themes/wall-snow.js     Snow page (dashboard resource)
- /wall_themes/wall-fitness.js  Fitness page: Apple Watch rings from the iPhone app's Apple Health sensors (dashboard resource);
  workouts arrive from Health Auto Export at a webhook (fitness.py)
- admin.py: the wall PIN ("sudo" for editing chores, deleting events, Snow and album lists)
- media-source://wall_themes       the slideshow's photos: the Immich albums picked in the Themes panel (media_source.py)
- wall_clock/* WebSocket API    cities, alarms and timers behind it (clock.py)
- wall_music/* WebSocket API    song lists and queue editing for the Music page (music.py)
- wall_snow/* WebSocket API     mountains and snow reports, and the snow_report action (snow.py)
- wall_sports/tsn WebSocket API  World Juniors (and other IIHF) games from TSN for the Sports page; TSN sends no CORS header (sports.py)
- /wall_themes/wall-whiteboard.js + /api/wall_whiteboard/*  the Draw page and its saved boards (whiteboard.py)
- /wall_themes/wall-news.js + wall_news/* WebSocket API    the News page: feeds in tabs, read every 15 min (news.py)
- /wall_themes/wall-games.js     Games page: Wordle, Sudoku, Tic-tac-toe, Crossword, Word finder (all in the page)
- /wall_themes/wall-games-dict.js, wall-games-globle.js   the games' big data files, from the
  wall_themes_data folder next to this one (ConfigMap home-assistant-cc-wall-themes-data)
- /wall_themes/wall-intercom.js + wall_intercom/* WebSocket API + wall_themes.broadcast  the Intercom page:
  typed or recorded messages on the house speakers; the voice satellite is the microphone (intercom.py)
- /api/wall_themes              every available theme as one JSON list (login required)

One theme = one JSON file with a day and a night palette. They come from two places:
- theme-*.json next to this file (git-managed, shipped with the ConfigMap)
- /config/wall_themes/*.json (drop-ins; picked up without a restart; same id wins over git)

Git-managed: shipped as the `home-assistant-cc-wall-themes` ConfigMap, mounted read-only
at /config/custom_components/wall_themes; loaded by packages/wall_themes.yaml.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
import re

from aiohttp import web

from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.core import HomeAssistant

from .admin import async_setup_admin
from .clock import async_setup_clock
from .fitness import async_setup_fitness
from .intercom import async_setup_intercom
from .media_source import async_setup_photos
from .news import async_setup_news
from .music import async_setup_music
from .snow import async_setup_snow
from .sports import async_setup_sports
from .whiteboard import async_setup_whiteboard

DOMAIN = "wall_themes"
HERE = Path(__file__).parent
SAFE_ID = re.compile(r"[a-z0-9_-]{1,40}")
_LOGGER = logging.getLogger(__name__)


def load_themes(drop_in: Path) -> list[dict]:
    """Read all theme files; a broken one is skipped and logged, never fatal."""
    themes: dict[str, dict] = {}
    files = sorted(HERE.glob("theme-*.json"))
    if drop_in.is_dir():
        files += sorted(drop_in.glob("*.json"))
    for path in files:
        try:
            theme = json.loads(path.read_text(encoding="utf-8"))
            if not SAFE_ID.fullmatch(theme["id"]) or not theme["name"]:
                raise ValueError("bad id or name")
            if not all(isinstance(theme[part], dict) for part in ("day", "night", "shape")):
                raise ValueError("day, night and shape must be objects")
        except (OSError, ValueError, KeyError, TypeError) as err:
            _LOGGER.warning("Skipping wall theme %s: %r", path, err)
            continue
        themes[theme["id"]] = theme
    return sorted(themes.values(), key=lambda t: (t.get("order", 100), t["name"]))


class WallThemesView(HomeAssistantView):
    """List the themes for a logged-in user."""

    url = "/api/wall_themes"
    name = "api:wall_themes"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._drop_in = Path(hass.config.path("wall_themes"))

    async def get(self, request: web.Request) -> web.Response:
        """Return every theme, read fresh so drop-ins need no restart."""
        return self.json(await self._hass.async_add_executor_job(load_themes, self._drop_in))


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Register the scripts and the theme list."""
    # every wall-*.js next to this file, so a new page only needs its ConfigMap line
    # plus the games' big data files from the wall_themes_data folder next to it (its own ConfigMap, 1 MiB limit)
    data = HERE.parent / "wall_themes_data"
    files = await hass.async_add_executor_job(
        lambda: sorted({p.name: p for d in (data, HERE) if d.is_dir() for p in d.glob("wall-*.js")}.items())
    )
    await hass.http.async_register_static_paths(
        [StaticPathConfig(f"/wall_themes/{name}", str(path), False) for name, path in files]
    )
    hass.http.register_view(WallThemesView(hass))
    await async_setup_admin(hass)
    await async_setup_clock(hass)
    async_setup_music(hass)
    await async_setup_snow(hass, DOMAIN)
    await async_setup_fitness(hass)
    await async_setup_photos(hass)
    async_setup_whiteboard(hass)
    await async_setup_news(hass)
    async_setup_sports(hass)
    async_setup_intercom(hass, DOMAIN)
    return True
