# Dispatcharr playlist-as-code

Curate custom IPTV playlists for [Dispatcharr](https://dispatcharr.lab.mainertoo.com)
from code, instead of clicking through 8,000+ streams in the UI.

## The model

In Dispatcharr, a **playlist == a Channel Profile**. The pipeline is:

```
M3U source ─▶ Stream (raw parsed entry) ─▶ Channel (curated, 1+ streams = failover)
                                              └─▶ Channel Profile (the "playlist")
```

Each profile is served to players at:

| Player   | URL                                                        |
|----------|------------------------------------------------------------|
| Jellyfin | M3U `…/output/m3u/<profile>` + guide `…/output/epg/<profile>` |
| Plex     | HDHomeRun tuner `…/hdhr/<profile>`                          |

## Workflow

```bash
./playlist.py sources                      # list your M3U sources
./playlist.py groups --nonempty            # browse channel groups

# 1. EXPORT matching streams to an editable spec
./playlist.py export --group "CA | News,CA | Sports" \
    --profile "Living Room" --no-adult -o living-room.yaml

# 2. EDIT living-room.yaml — rename, renumber, drop rows, merge stream IDs into one
#    channel for failover, set tvg_id for EPG. Keys starting with "_" are ignored.

# 3. APPLY — dry-run first (default), then commit
./playlist.py apply living-room.yaml          # shows plan, writes nothing
./playlist.py apply living-room.yaml --commit # creates groups+channels+profile

# 4. URLs to paste into Plex/Jellyfin
./playlist.py urls "Living Room"
```

`--commit` writes the created channel `id`s back into the spec, so re-applying the
same file is an exact, idempotent update (rename/renumber/reorder and re-apply).

## Curated "Core" lineup

`curate_core.py` builds `core.yaml` — a ~107-channel mainstream lineup (US/CA locals,
news, entertainment incl. playoff carriers, US+CA sports, French) merged across **both**
sources for failover. Edit the block definitions at the top to taste, then:

```bash
./curate_core.py                          # (re)build core.yaml
./playlist.py apply core.yaml --isolate   # dry-run; --isolate = dedicated channels
./playlist.py apply core.yaml --isolate --commit
```

`--isolate` creates **dedicated** channels for this profile and never reuses/edits your
existing channels by name — so it can't disturb your other profiles (News/Sports/MLB/…).
Channel ids are written back into `core.yaml` on commit for idempotent re-apply.

Dispatcharr switches every **new** channel on in **every** profile. Under `--isolate`,
`apply` therefore also switches the channels it just created off in all other profiles.

## NFL lineup

`nfl.yaml` is the `NFL` profile (51 channels): NFL Network / RedZone / NFL Channel
(700–702), the weekly game slots `NFL Game 01–16` (710–725, each with its SD stream as
failover) and the 32 team channels (730–761, both providers merged by `tvg_id`).

RedZone and the 16 game slots are also part of **Core**: they are kept, with their ids, in
`core.yaml`. `curate_core.py` does not know about them, so after regenerating `core.yaml` copy
those 17 entries back from `nfl.yaml` (and the NHL/NBA game slots from the old `core.yaml`)
before applying, or the `--isolate` roster step will drop them from Core.

## Core numbering (since 2026-12-30)

| Numbers | Block |
|---------|-------|
| 100–131 | CA Sports (TSN, Sportsnet, …) |
| 200–217 | US Sports (ESPN, FS1, …) |
| 300–316 | US Locals (Los Angeles) |
| 330–337 | US News |
| 400–422 | US Entertainment |
| 500–507 | CA Locals |
| 600–608 | CA French |
| 701, 710–725 | NFL RedZone, `NFL Game 01–16` |
| 800–829 | `NHL Game 01–30` (stream: `Sports \| NHL (2)` slot NN; names the broadcast feed) |
| 900–919 | `NBA Game 01–20` (stream: `Sports \| NBA` slot NN) |

## Third provider: Empire-Sparta-DM (2026-12-31)

M3U account 5 (Xtream, 2 connections, ~16.6k streams; its own XMLTV source id 10, unused so far). Its
streams are added **last** on Core channels: 2nd where a channel had one provider, 3rd (or later) where
Eros and Delta were both there. Picked by name/call sign within plausible groups (its tvg ids are a
different, partly wrong scheme), then **probed with ffprobe one at a time**; only streams that played
were added (44 channels). Many Sparta streams time out or return 400 even when retried slowly; these
had candidates that never played on 2026-12-31: 101 CTV Speed, 104 Fox Sports Racing, 105 Golf Channel, 109 MLB Network, 110 NBA TV, 112 One Soccer, 115 Sportsnet East, 201 ESPN2, 204 ESPN Deportes, 205 ESPN8: The Ocho, 206 Spectrum SportsNet LA (Dodgers), 207 Spectrum SportsNet (Lakers), 209 Tennis Channel 2, 213 NBA TV, 214 MLB Network, 215 Golf Channel, 300 ABC, 301 CBS, 302 CBS, 303 NBC, 304 FOX, 307 CW, 333 CNBC, 335 The Weather Channel, 336 BBC World News, 337 NewsNation, 402 truTV, 404 Discovery Channel, 406 HGTV, 407 Food Network, 409 AMC, 410 FX, 412 Bravo, 413 Comedy Central, 417 Nat Geo Wild, 418 Animal Planet, 419 Syfy, 420 Freeform, 422 Lifetime, 503 CTV Calgary, 504 CTV Edmonton, 506 Global Calgary, 507 Global Edmonton, 602 RDS Info, 603 TVA Sports. No Sparta stream exists for beIN Canada,
Euro Sport World, HPITV, Sportsnet World +1..+4, LA PBS/KCOP, CBC Calgary or the French channels; its
game slots are numbered differently from Eros's, so they are not used as slot backups.

## Game-slot guide (NFL / NHL / NBA)

No XMLTV feed lists the slot games, so `./sports-slots-epg.sh Core` creates three Dispatcharr
*Custom Dummy EPG* sources (`Game slots NFL/NHL/NBA`) that read the channel's **stream name**
with regexes and links every `<LEAGUE> Game NN` channel to them. Example names it parses:

```
NHL 02: Buffalo Sabres vs. Florida Panthers (Sabres Broadcast) @ 30 Dec 06:30 PM ET
NHL 01: Capitals vs. Islanders (12.30 4:00 PM ET)
NHL 01: Washington Capitals vs. New York Islanders @ Dec 30 3:30PM ET
NBA 01: Pelicans vs. Pistons @ 30 Dec 06:58 PM ET
```

The guide shows `Later: A at B` before the game, `A at B` (sub-title: the broadcast feed) for 3½ h
(NFL), 3 h (NHL) or 2½ h (NBA), and `No game scheduled` afterwards or for an empty slot. Times are
Eastern. Listings are built each time the guide is fetched, so they follow the stream names; the
names change when Dispatcharr re-reads the provider playlist, which is why the Eros account
refreshes every **4 h**. `link-epg-logos.sh` leaves these channels on their dummy source.

## EPG guide data + logos (important)

The REST API create does **not** auto-link EPG/logos like the UI does. After
`apply ... --commit`, run:

```bash
./link-epg-logos.sh Core
```

This sets each channel's logo (from its stream's `logo_url`), links it to the guide source whose
listings reach furthest ahead, and refreshes the sources that gained channels. Add `--dry-run` to
only look. Keep the printed `UNDO` line if you may want the old links back.

Reach matters: Plex copies the guide once a day, so a source that covers only ~24 h leaves the grid
blank for hours every day.

Two things that bit us setting up `Core`:
1. **EPG match needs the provider's own EPG source.** The stream `tvg_id`s (e.g. `ESPN.us`,
   `TSN1.ca`) only exist in the `Empire-Eros-DM` / `Empire-Delta-DM` XMLTV sources — the
   community (jesmann) sources use different ids (see `ALSO` in the script). Those provider sources must be **active**.
2. **Dispatcharr only stores programmes for *mapped* channels at fetch time** — so you must
   link channels first (above), *then* the refresh keeps their programmes. Linking after a
   stale fetch shows channels with 0 programmes until the next refresh.

Plex/Jellyfin cache the guide — reload guide data in the client after a refresh.

## ⚠️ Name-collision footgun

`apply` matches spec channels to **existing** channels by **name** (global, not
per-profile). If a name already exists, the plan shows `~ update [id]` and `--commit`
will **PATCH that shared channel** — changing its number/group/streams everywhere it's
used (e.g. your existing News/Sports/MLB profiles). Always read the dry-run `~ update`
lines first. To avoid touching an existing channel, rename the row in your spec.

## Auth

Reads `credentials.sops.yaml` (SOPS-encrypted) via `sops -d`, or env
`DISPATCHARR_URL` / `DISPATCHARR_API_KEY`. The API key is sent as
`Authorization: ApiKey <key>`. Re-mint/revoke in the Dispatcharr UI (Settings) or via
the pod's Django shell (`User.api_key`).

Stdlib + PyYAML only — no `pip install` beyond `pyyaml`.
