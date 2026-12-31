#!/usr/bin/env bash
# Link EPG guide data + logos for every channel in a Dispatcharr profile.
#
# The REST API create does NOT auto-link EPG/logos the way the UI does, so after
# `playlist.py apply ... --commit` run this to:
#   - set each channel's logo from its first stream's logo_url
#   - link each channel to the guide source whose listings reach FURTHEST AHEAD
#
# The reach is measured in the feed files Dispatcharr has downloaded, not in its database:
# Dispatcharr only stores programmes for channels already linked to a source, so counting stored
# programmes always picks the current source again. (That kept Core on a provider feed that only
# covers ~24 h, and the guide went blank in Plex and Jellyfin every afternoon until 2026-12-20.)
#
# Afterwards the sources that gained channels are refreshed, so their programmes are stored.
#
# Usage:  ./link-epg-logos.sh [ProfileName] [--dry-run]   (default: Core)
# Prints the old links as JSON ("UNDO ...") so a change can be reversed.
set -euo pipefail
PROFILE="${1:-Core}"
DRY="${2:-}"
CTX="${KCTX:-production}"
NS="${KNS:-media}"
echo "Linking EPG+logos for profile '$PROFILE' (reads every feed file, takes a minute or two) ..."

kubectl --context "$CTX" -n "$NS" exec -i deploy/dispatcharr -- sh -c \
  "cd /app && PATH=/dispatcharrpy/bin:\$PATH PROFILE='$PROFILE' DRY='$DRY' python manage.py shell -c 'exec(__import__(\"sys\").stdin.read())'" <<'PY'
import datetime as D, gzip, json, os, re
from collections import Counter
from apps.channels.models import Channel, ChannelProfile, Logo
from apps.epg.models import EPGData, EPGSource
from apps.epg.tasks import refresh_epg_data

# Channels whose own tvg_id has no good listings: ids to try as well.
ALSO = {
    "PBSKOCE.us": ["KOCE-DT(PBS)(KOCEDT).us", "KOCE(PBS)(KOCE).us"],
    "KLCS-DT.us_locals1": ["KLCS-DT(PBS)(KLCSDT).us", "KLCS(PBS)(KLCS).us"],
    "NOOVO-Montreal-CFJP.ca": ["CFJP-DT(NOOVO)(CFJPDT).ca", "CFJP(NOOVO)(CFJP).ca"],
    "MLBNetwork.ca": ["MLBNetwork(MLBN).ca", "MLBNetwork(MLBN).us"],
    "FoxSportsRacing.ca1": ["FoxSportsRacing(FSR).ca", "FoxSportsRacingHD(FSRHD).ca"],
    "T2.us": ["TheTennisChannel2(T2).us", "TennisChannel2.us"],
}
NOW = D.datetime.now(D.timezone.utc)
PROGRAMME = re.compile(rb"<programme ([^>]*)>")


def reach(source):
    """{tvg_id: hours of listings left} in the source's downloaded file."""
    path = next((p for p in (getattr(source, "extracted_file_path", None), source.file_path) if p and os.path.exists(p)), None)
    if not path:
        return {}
    with open(path, "rb") as f:
        op = gzip.open if f.read(2) == b"\x1f\x8b" else open
    last, buf = {}, b""
    with op(path, "rb") as f:
        while chunk := f.read(1 << 22):
            buf += chunk
            end = 0
            for m in PROGRAMME.finditer(buf):
                end = m.end()
                c, e = re.search(rb'channel="([^"]*)"', m[1]), re.search(rb'stop="(\d{14}) ?([+-]\d{4})?', m[1])
                if c and e:
                    v = (e[1] + (e[2] or b"+0000")).decode()
                    last[c[1]] = max(last.get(c[1], ""), v)
            buf = buf[max(end, len(buf) - 4096):]
    return {k.decode(errors="replace"): (D.datetime.strptime(v, "%Y%m%d%H%M%S%z") - NOW).total_seconds() / 3600 for k, v in last.items()}


prof, dry = ChannelProfile.objects.get(name=os.environ["PROFILE"]), os.environ.get("DRY") == "--dry-run"
chans = list(Channel.objects.filter(channelprofilemembership__channel_profile=prof, channelprofilemembership__enabled=True)
             .select_related("epg_data__epg_source").order_by("channel_number"))
feeds = {s.id: reach(s) for s in EPGSource.objects.filter(is_active=True)}
left = lambda e: feeds.get(e.epg_source_id, {}).get(e.tvg_id, 0) if e else 0

undo, changed, refresh, logos, short = {}, [], set(), 0, []
for ch in chans:
    cur, tvg = ch.epg_data, ch.tvg_id or ""
    slot = bool(cur and cur.epg_source.source_type == "dummy")   # game slots: guide read from the stream name (sports-slots-epg.sh)
    ids = [i for i in dict.fromkeys([tvg, cur.tvg_id if cur else "", *ALSO.get(tvg, []), *ALSO.get(cur.tvg_id if cur else "", [])]) if i]
    best = None if slot else max(EPGData.objects.filter(tvg_id__in=ids, epg_source__is_active=True), key=left, default=None)
    if best and (cur is None or left(best) > left(cur) + 6):     # 6 h: do not flip between equals
        undo[ch.id] = cur.id if cur else None
        refresh.add(best.epg_source_id)
        ch.epg_data = best
        changed.append(ch)
    if not slot and left(ch.epg_data) < 24:
        short.append(f"{ch.channel_number:g} {ch.name} ({left(ch.epg_data):.0f} h)")
    if not ch.logo_id and not dry:
        st = ch.streams.first()
        if st and st.logo_url:
            ch.logo, _ = Logo.objects.get_or_create(url=st.logo_url, defaults={"name": ch.name})
            ch.save(update_fields=["logo"])
            logos += 1
print("UNDO (channel id: old epg_data id)", json.dumps(undo))
print("links changed:", len(changed), "| logos set:", logos, "| channels per source:",
      dict(Counter(ch.epg_data.epg_source.name if ch.epg_data else "none" for ch in chans)))
print("less than 24 h of listings left:", "; ".join(short) or "none")
if dry:
    print("DRY RUN, nothing saved")
else:
    Channel.objects.bulk_update(changed, ["epg_data"])           # no per-channel parse jobs; the refresh below does it once
    for i in refresh:
        refresh_epg_data.delay(i)
    print("queued refresh for", len(refresh), "source(s)")
PY
echo "Done. Allow a few minutes, then refresh the guide in Plex and Jellyfin."
