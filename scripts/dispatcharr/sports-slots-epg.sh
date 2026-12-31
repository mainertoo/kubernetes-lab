#!/usr/bin/env bash
# Guide data for the game-slot channels (NFL/NHL/NBA Game NN) in a Dispatcharr profile.
#
# The provider publishes each night's games as numbered slot streams whose NAME carries the game,
# e.g. "NHL 02: Buffalo Sabres vs. Florida Panthers (Sabres Broadcast) @ 30 Dec 06:30 PM ET",
# "NHL 01: Capitals vs. Islanders (12.30 4:00 PM ET)", "NBA 01: Pelicans vs. Pistons @ 30 Dec 06:58 PM ET".
# No XMLTV feed lists them, so this creates (or updates) one Dispatcharr "Custom Dummy EPG" source
# per league that reads the channel's first STREAM name with regexes (name_source=stream) and links
# every "<LEAGUE> Game NN" channel of the profile to it. Dispatcharr builds these listings each time
# the guide is fetched, so they follow the stream names: the game, "Later: …" before it, "No game
# scheduled" after it or when the slot is empty. "A vs. B" in the provider's names is A at B.
#
# The names only change when Dispatcharr re-reads the provider playlist, so the Eros account
# (which carries the slots) refreshes every 4 h: once a day at ~09:30 UTC missed the NHL slots,
# which the provider fills later in the day.
#
# link-epg-logos.sh leaves channels on a dummy source alone. Times in the names are Eastern.
#
# Usage:  ./sports-slots-epg.sh [ProfileName]   (default: Core)
set -euo pipefail
PROFILE="${1:-Core}"
CTX="${KCTX:-production}"
NS="${KNS:-media}"

kubectl --context "$CTX" -n "$NS" exec -i deploy/dispatcharr -- sh -c \
  "cd /app && PATH=/dispatcharrpy/bin:\$PATH PROFILE='$PROFILE' python manage.py shell -c 'exec(__import__(\"sys\").stdin.read())'" <<'PY'
import os
from apps.channels.models import Channel
from apps.epg.models import EPGData, EPGSource

BASE = {
    "name_source": "stream", "stream_index": 1, "timezone": "America/New_York",
    # "NHL 02: Buffalo Sabres vs. Florida Panthers (Sabres Broadcast) @ …"  → team1, team2, feed
    "title_pattern": r"^(?<league>NBA|NHL|NFL) (?<slot>\d+):\s*(?:4K\s+)?(?<team1>.+?)\s+(?:vs\.?|@|at)\s+(?<team2>.+?)"
                     r"\s*(?:\((?<feed>[^)]*Broadcast)\)\s*)?(?:@ |\(\d)",
    "time_pattern": r"(?<hour>\d{1,2}):(?<minute>\d{2})\s*(?<ampm>AM|PM)",
    # "(12.30 …", "@ 30 Dec …" or "@ Dec 30 …" (the regex module allows a name in each branch)
    "date_pattern": r"(?:\((?<month>\d{1,2})\.(?<day>\d{1,2})|@ (?<day>\d{1,2}) (?<month>[A-Za-z]{3})|@ (?<month>[A-Za-z]{3}) (?<day>\d{1,2}))",
    "title_template": "{team1} at {team2}",
    "subtitle_template": "{feed}",
    "description_template": "{league}: {team1} at {team2}.",
    "upcoming_title_template": "Later: {team1} at {team2}",
    "upcoming_description_template": "{league}: {team1} at {team2} starts at {hour}:{minute} {ampm} ET.",
    "ended_title_template": "No game scheduled",
    "ended_description_template": "Last game: {team1} at {team2}.",
    "fallback_title_template": "No game scheduled",
    "fallback_description_template": "This slot carries a game when the provider schedules one.",
    "include_live": True,
    "category": "Sports",
}
MINUTES = {"NFL": 210, "NHL": 180, "NBA": 150}

for league, minutes in MINUTES.items():
    src, made = EPGSource.objects.get_or_create(name=f"Game slots {league}", defaults={"source_type": "dummy"})
    src.source_type, src.is_active = "dummy", True
    src.custom_properties = {**BASE, "program_duration": minutes}
    src.save()                                   # a dummy source gets its one EPGData row from a signal
    data = EPGData.objects.get(epg_source=src)
    chans = Channel.objects.filter(name__regex=rf"^{league} Game \d\d$",
                                   channelprofilemembership__channel_profile__name=os.environ["PROFILE"],
                                   channelprofilemembership__enabled=True)
    print(f"{src.name}: {'created' if made else 'updated'}, {chans.update(epg_data=data)} channels linked")
PY
echo "Done. Refresh the guide in Plex and Jellyfin to pick it up."
