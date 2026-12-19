"""Skylight Calendar helpers: a delete-event action for calendar entities.

HA's calendar integration can create events from an action (calendar.create_event)
but deletes them only through the frontend's WebSocket command. Voice "undo that"
needs a delete an automation or script can call, so this integration adds one:

    skylight_calendar.delete_event(entity_id, summary, start)

It finds the event on that calendar whose title matches `summary` (case-insensitive)
and that starts at `start` — a local "YYYY-MM-DD HH:MM[:SS]" for a timed event or
"YYYY-MM-DD" for an all-day one — and deletes it. Exactly one match is required:
zero or several matches delete nothing and return an error. Recurring events are
never deleted (only a single instance would go, which is not what undo means).

Git-managed: shipped as the `home-assistant-cc-skylight-calendar` ConfigMap and
mounted read-only at /config/custom_components/skylight_calendar; loaded by the
`skylight_calendar:` key in packages/skylight_calendar.yaml.
"""

from __future__ import annotations

import datetime as dt
import logging
from typing import Any

from homeassistant.components.calendar import CalendarEntityFeature
from homeassistant.components.calendar.const import DATA_COMPONENT
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.util import dt as dt_util

_LOGGER = logging.getLogger(__name__)
DOMAIN = "skylight_calendar"


def _parse_start(value: str) -> dt.date | dt.datetime:
    """Return a date (all-day) or an aware local datetime."""
    value = value.strip()
    if len(value) == 10:
        return dt.date.fromisoformat(value)
    parsed = dt_util.parse_datetime(value)
    if parsed is None:
        raise ServiceValidationError(f"start {value!r} is not a date or date-time")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt_util.get_default_time_zone())
    return dt_util.as_local(parsed)


def _same_start(event_start: dt.date | dt.datetime, wanted: dt.date | dt.datetime) -> bool:
    if isinstance(wanted, dt.datetime):
        return isinstance(event_start, dt.datetime) and dt_util.as_local(
            event_start
        ).replace(second=0, microsecond=0) == wanted.replace(second=0, microsecond=0)
    return not isinstance(event_start, dt.datetime) and event_start == wanted


async def async_setup(hass: HomeAssistant, config: dict[str, Any]) -> bool:
    """Register skylight_calendar.delete_event."""

    async def delete_event(call: ServiceCall) -> dict[str, Any]:
        entity_id = str(call.data.get("entity_id", "")).strip()
        summary = str(call.data.get("summary", "")).strip()
        start_raw = str(call.data.get("start", "")).strip()
        if not (entity_id.startswith("calendar.") and summary and start_raw):
            raise ServiceValidationError("entity_id (calendar.*), summary and start are required")

        component = hass.data.get(DATA_COMPONENT)
        entity = component.get_entity(entity_id) if component else None
        if entity is None:
            raise ServiceValidationError(f"{entity_id} is not a calendar entity")
        if not (entity.supported_features or 0) & CalendarEntityFeature.DELETE_EVENT:
            raise ServiceValidationError(f"{entity_id} does not support deleting events")

        wanted = _parse_start(start_raw)
        if isinstance(wanted, dt.datetime):
            window_start, window_end = wanted - dt.timedelta(minutes=1), wanted + dt.timedelta(minutes=1)
        else:
            midnight = dt.datetime.combine(wanted, dt.time(), dt_util.get_default_time_zone())
            window_start, window_end = midnight, midnight + dt.timedelta(days=1)

        events = await entity.async_get_events(hass, window_start, window_end)
        matches = [
            ev
            for ev in events
            if (ev.summary or "").strip().lower() == summary.lower()
            and _same_start(ev.start, wanted)
        ]
        if len(matches) != 1:
            return {"deleted": False, "error": f"found {len(matches)} matching events, deleted nothing"}
        event = matches[0]
        if not event.uid:
            return {"deleted": False, "error": "event has no uid"}
        if event.rrule or event.recurrence_id:
            return {"deleted": False, "error": "event is recurring, deleted nothing"}

        try:
            await entity.async_delete_event(event.uid)
        except (HomeAssistantError, ValueError) as ex:
            raise HomeAssistantError(f"delete failed: {ex}") from ex
        _LOGGER.info("Deleted %r (%s) from %s", event.summary, event.start, entity_id)
        return {"deleted": True, "summary": event.summary, "start": str(event.start)}

    hass.services.async_register(
        DOMAIN, "delete_event", delete_event, supports_response=SupportsResponse.OPTIONAL
    )
    return True
