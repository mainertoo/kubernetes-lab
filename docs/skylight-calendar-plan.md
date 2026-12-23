# Skylight Family Calendar — DIY Build Plan

> Status: **Building — revision 3** (2026-12-18; rev 2 2026-12-12; first written 2026-06-18). A self-hosted
> "Skylight clone": a wall-mounted touchscreen family calendar **with a voice assistant**,
> driven by Home Assistant and the apps already running in the homelab (Google Calendar,
> Grocy, Donetick, DumbDo, Immich, Mealie) plus **Music Assistant**.
>
> **Revision 3** records what is live and the decisions taken after an adversarial review —
> see [Revision 3](#revision-3--voice-live-review-decisions-2026-12-18). It overrides Revision 2
> where they disagree.
>
> **Revision 2 supersedes** the architecture diagram, "HA stays on its VM", and the open-items
> list below — see [Revision 2](#revision-2--voice-siri-and-music-2026-12-12).

## Revision 3 — voice live, review decisions (2026-12-18)

### Live now

- **Voice pipeline (rev-2 build step 1) — done.** HA pipeline **"Home (Spark voice)"** is the
  *preferred* pipeline since 2026-12-20, so the Siri Assist shortcut uses it too:
  STT `stt.spark_whisper` (whisper large-v3-turbo, Spark GPU) → **prefer local intents** →
  fallback agent **`conversation.spark_llm`** → TTS `tts.spark_kokoro` (Kokoro, `af_heart`,
  Spark GPU). **"Home (local voice)"** (faster-whisper and Piper on cluster CPU) stays as the
  backup. No wake word yet (no satellite).
- **The LLM is the DGX Spark.** HA's core **LiteLLM** integration is only a generic
  OpenAI-compatible client (there is no LiteLLM proxy); it points straight at the Spark's vLLM,
  `http://spark-llm.spark-egress.svc.cluster.local:8000/v1`, model **`spark-main`**
  (Qwen4-35B-A3B NVFP4, reasoning on, since 2026-12-18). LLM API = Assist ("Device control");
  the system prompt asks for short plain-text replies because they are spoken, tells the model
  to search instead of answering current questions from memory, and names the home town for
  location questions (the town is only in HA, not in this public repo).
- **Voice tools** (package `apps/base/home-assistant/packages/web_search.yaml`, #2844 + #2847),
  exposed to Assist so the agent can call them:
  - `script.web_search(query)`: in-cluster Firecrawl `/v2/search` with the top 3 pages' text,
    cleaned and capped at ~2000 characters each.
  - `script.weather_forecast(kind)`: `weather.get_forecasts` on `weather.forecast_home`
    (HA's own `HassGetWeather` tool only reports current conditions). HA 2026.12 has no core OpenAI
  integration with a custom base URL; LiteLLM is the one that does.
- ⚠️ **Not in git:** the LiteLLM config entry, the agent and the pipeline live in HA `.storage`
  (created through the UI/REST config flow). The HA volume backup covers them; a rebuild from
  git alone does not. Re-create from this section if lost.
- **Music Assistant (step 2) — done** (MA 2.11, sidebar panel, Sign in with Home Assistant).

Measured agent latency with Qwen4 (agent only, no STT/TTS, 2026-12-18): plain answers and
device or forecast tool calls **0.2–3.7 s** (0.7–2.6 s with 8 other streams on the Spark); web
questions **6–10 s** (one with a very large result page still ~15 s). The model always reasons and
HA's LiteLLM integration can't send `chat_template_kwargs: {enable_thinking: false}` (no
`extra_body`); with Qwen4 that no longer matters. A separate reasoning-off model ("spark-fast",
Qwen3.6) was tried the same day and removed: faster, but it got kitchen arithmetic and the time
of day wrong. Never change vLLM's global default — Hermes, Open Notebook and Karakeep share it.
The earlier Qwen3.6 figures (1.5–2 s plain, ~6 s with a tool) are superseded.

### Decisions (owner, 2026-12-18)

| Topic | Decision |
|---|---|
| Sliding-door locks (`lock.sliding_door_1..5`) | **Stay voice-controllable** (exposed to Assist, so the LLM can reach them too). The 3D-printer plug stays unexposed. **Changed 2026-12-20 (owner):** the assistant may also see, lock and unlock the front and studio doors and open and close both garage doors, asking first before it unlocks or opens; status questions are answered from the real state, not by the model (`packages/doors_voice.yaml`). |
| Build order | **Build it all at once.** The review's proposed order (security → prototype → family pilot → voice → hardware) is rejected; no family pilot gate. |
| Launch scope | **All five apps at launch:** Google Calendar, Donetick, Grocy, Mealie, DumbDo (+ Immich idle). *Superseded 2026-12-18:* Grocy is out of HA (see "App roles", below). |
| App roles (2026-12-18) | **Mealie owns the shopping list** as well as recipes and the meal plan; **Donetick owns all chores**, household maintenance included (label "Maintenance"). **Grocy is removed from HA** but stays deployed in the cluster: it had no data (0 products, stock, chores, list items) and its HA integration can't add free-text shopping-list items. Pantry stock and expiry tracking are dropped until someone wants them. This replaces "Mealie ↔ Grocy overlap" below. |
| Family adoption | Not a design driver — build the dashboard as planned; how the family uses it is up to them. |
| Voice latency | **Fix on the Spark side** (model/serving work on the DGX Spark), not with an HA-side proxy first. Done 2026-12-18: Qwen4 `spark-main` (see "Live now"). |
| Google Calendar | **HA's own Google Calendar integration** (Calendar REST API, an ordinary OAuth client not marked "agentic"), set up after the app integrations. Not Google's Calendar MCP server: see below. |

### Adversarial review (Codex, 2026-12-18) — what we took

The review read the NetworkChuck transcript, then attacked this plan. Taken:

- **code-server had no auth** on HA's host network (`:8081` reachable on the node IP,
  bypassing Authentik) — fixed by `--auth password` (PR on `fix/home-assistant-code-server-auth`).
- **This plan was wrong about locks**: it said locks were excluded from Assist; the five
  sliding-door locks are exposed (now a recorded decision, above).
- **Draft dashboard bugs to fix while building** (`skylight-calendar-dashboard.yaml`):
  the add-event button calls `calendar.create_event` with no data; chore cards lack complete
  buttons; Grocy entity types don't match `custom-components/grocy`; Mealie creates one calendar
  **per meal type**, not one; `auto-entities` is missing from the resources; `kiosk_mode` belongs
  at dashboard root, not in a view.
- **Kiosk auth:** the wall browser holds a long-lived HA session — give it a dedicated
  non-admin HA user, never an admin login or a token in the URL.
- **Wake-on-motion MQTT:** the mini PC needs its own Mosquitto user + topic ACL; keep the
  password out of scripts and process arguments.
- **Verify on each device:** Siri via the Assist shortcut (iPhone, Watch, HomePod separately);
  speakerphone echo cancellation + music ducking with the satellite.
- **Facts corrected:** the TD2760 is an MVA panel with a light anti-glare coating, not matte
  IPS, and may cost more than the BOM says (re-price before buying); HA, Music Assistant and
  Wyoming all run on worker-2 (one failure domain — accepted for now).

Not taken: the reordered build, the family pilot, launching with fewer apps.

### Google Calendar and Google's MCP rule (checked 2026-12-18)

Google made its Calendar MCP server generally available on 2026-11-24 and announced that from
**2027-02-01** "external AI agents or similar access tools" must reach Workspace data through its
MCP servers (or `gwscli`); agents that keep calling the REST API directly are held to Standard
Tier quotas. Its October note says apps "that only call Google Workspace REST APIs" are not
affected, and nothing deprecates the REST API itself.

- **Sync and the dashboard:** HA's Google Calendar integration polls a few calendars through
  the REST API: the unaffected case. The dashboard needs calendar *entities*, which only this
  integration provides; an MCP server gives the agent tools, not entities.
- **Voice "add an event":** the LLM asks HA, and HA calls the REST API. Google's addendum
  covers tools "driven by an AI model", so this part is a grey area; its stated consequence is a
  quota cap far above a family's use, not a block.
- **Fallback:** if Google enforces against that case, move only the agent's calendar *writes* to
  Google's Calendar MCP, attached to the agent through HA's MCP client integration (needs a
  separate OAuth client marked agentic; Google's server asks the user to approve actions; HA's
  support for both is unverified). The dashboard path doesn't change.

Sources: [Calendar API release notes](https://developers.google.com/workspace/calendar/release-notes),
[usage tiers](https://developers.google.com/workspace/guides/quota-usage-tiers),
[Workspace AI Tools Addendum](https://workspace.google.com/terms/ai-tools).

### Build step 3 — app integrations (2026-12-18)

- **Mealie:** HA core integration, connected (API token; URL
  `http://mealie.mealie.svc.cluster.local:9000`). Seven meal-plan calendars; the dinner one
  (alias "Dinner") is exposed to Assist. Its to-do entities support free-text items, so it can
  own the shopping list (it does since 2026-12-18; see below). ⚠️ Mealie's Authentik login was
  found broken the same day: fix it before the family is pointed at Mealie.
- **Donetick:** official custom integration `donetick/donetick-hass-integration` 2.0.1 (no
  tagged releases; commit `3e8cdea`, via Marketplace as a custom repository), connected.
  `todo.all_tasks` is exposed as "Chores".
- **Grocy:** connected and then **removed from HA** the same day (entry deleted, integration
  uninstalled). Its HA integration (`iamkarlson/grocy` 2.4.1) raises `NotImplementedError` when
  asked to add a shopping-list item, because Grocy items need a product. Grocy itself stays
  deployed. The iCal route added for HA (#2849) was removed again with it.
- **Shopping list for voice: Mealie** (list "Shopping list", created via the API 2026-12-18;
  `todo.kitchen_mealie_shopping_list`, aliases "Shopping list" and "Grocery list"). HA's built-in
  `todo.shopping_list` is unexposed. Tested: local intent adds in 1.6 s, the LLM agent in 2.9 s,
  read-back in 0.7 s; items appear in Mealie.
- **Marketplace** (HA 2026.12's built-in successor to HACS, `marketplace` integration) manages
  the custom integrations and frontend cards; GitHub is connected.
- **Assist exposure** is declared in `scripts/home-assistant/registry-overrides.yaml`; HA exposes
  every new to-do list by default, so unwanted ones are declared `expose: false` there.
- **Google Calendar:** done the same day; see Build step 4.

### Build step 4 — Google Calendar (2026-12-18)

- **Account:** a dedicated household Google account, not anyone's personal one. It owns the
  Google Cloud project, the OAuth client (type **Web application**, redirect
  `https://my.home-assistant.io/redirect/oauth`, not marked agentic) and the calendars. The
  consent screen is **External** and **published** ("In production"): in Testing, Google blocks
  sign-in for non-test users (Error 403 access_denied) and tokens expire every 7 days. No logo
  (a logo makes a published app need verification).
- **Calendars** (all owned by that account, so they appear as entities): Family, plus one per
  member (Darcy, Preya, Mason). Each is shared to the members' own accounts with "Make changes
  to events". The account's primary calendar is unexposed. Birthdays and US holidays are
  exposed read-only. Calendars shared *into* the account (e.g. a personal calendar) are not
  guaranteed to show up: HA's docs only promise "My calendars".
- **Integration:** HA core `google`, Read/Write. Verified: create, read back and delete
  (WebSocket) on the Family calendar.
- **Voice:** calendars are exposed to Assist with aliases ("Family", "Mason's calendar", …), so the
  agent reads them through HA's calendar tool. Adding goes through `script.add_calendar_event`
  (package `skylight_calendar.yaml`): whose calendar, title, local start/end or an all-day date,
  and a spoken confirmation with weekday and date so a misheard request is caught.
- **Undo:** "undo that" runs `script.undo_calendar_event`, which deletes the last event added
  by voice and nothing else (title and start must match exactly one event). HA has no action
  that deletes a calendar event, so a small git-managed custom integration
  (`apps/base/home-assistant/custom_components/skylight_calendar`, mounted read-only from a
  ConfigMap) adds `skylight_calendar.delete_event`.

### Build step 5 — hardware ordered (2026-12-19)

Replaces the screen, compute and audio picks in Revision 2 and the parts lists below.

| Part | Choice | Status | Why |
|---|---|---|---|
| Screen | **ViewSonic TD3207**, 32" 1080p, 10-point PCAP, refurbished | Ordered | Rated for 24/7 use, 450 nits, plenty of wall space. The TD2760 (27") was the cheaper fallback. |
| Computer | **Raspberry Pi 5** with power supply and cooler; 3D-printed case | Ordered | N100 mini PCs rose from ~$150 to ~$330+, and voice no longer runs on this computer, so it only shows a web page. |
| Voice | **Home Assistant Voice Preview Edition** | Ordered, backordered to about the end of January 2027 | Finished product with mics, speaker, wake word and an echo-cancellation chip. Talks to HA directly, so voice works with the wall computer off. Replaces the USB speakerphone and `linux-voice-assistant`. |

- **Screen facts:** 29.4 x 17.8 x 2.5 in, 28.2 lb, VESA 400 x 200 or 200 x 100, HDMI and DisplayPort
  in, touch over USB Type-B, external power supply, 2 x 2 W speakers, no microphone listed.
- **Bench-test before any wall work**, inside the return window: ViewSonic lists Windows and macOS
  touch support, not Linux. Check touch and multi-touch on the Pi, a passive pen, reflections (2%
  haze, glossier than the TD2760), speakers, and that the screen sleeps and wakes with the Pi.
- **Wall:** power and Ethernet are being added at the spot. Recessed box clear of the mount's bolt
  holes, three plugs plus a spare, two Cat6 runs, mount fixed to studs or blocking.
- **In the box** (per the listing): power, HDMI and USB A-to-B (touch) cables. No mount or screws.
- **Refurbished terms** (per the listing's warranty field): 30-day DOA full refund, then a 90-day
  repair warranty, not the 3 years a new unit gets.
- **Still to buy:** micro-HDMI to HDMI cable, storage for the Pi, a passive stylus. After the bench
  test: low-profile mount and recessed box, once the port positions and VESA screw size are known.

### Build step 6 — dashboard, first version (2026-12-19)

- **Built from HA cards** (owner's choice over Family Hub and The Burrow, because it keeps Mealie and
  Donetick). Live at `/family-wall/home`; backup copy in `skylight-calendar-dashboard.yaml`.
- **On it:** seven-day calendar from today with weather, tonight's dinner, chores, shopping list,
  kitchen music, and live scores (Canadiens, Oilers, Packers, Dodgers) through Team Tracker.
- **Live TV page:** a "Watch live TV" button opens Jellyfin Live TV (fed by Dispatcharr, whose own page
  refuses embedding) in a subview with a back arrow. Plays with sound on the Mac; Pi 5 playback untested.
- **Scores hide** unless a game is live, within 7 days, or finished in the last 2 days.
- **Top bar:** Photos, House Control, Whiteboard, Live TV, Chat. Chat opens the existing voice agent
  (`Home (local voice)`). House Control opens the touch map (build step 7).
- **Photos:** WallPanel slideshow of the Immich albums picked in the Themes panel (any album shared with the
  wall's Immich account; "Family Wall" first), through HA's Immich integration (Immich refuses framing) and the
  wall's own media source, which serves Apple HEIC photos as Immich's JPEG preview. Starts from the Photos button
  or after 5 idle minutes.
- **Score buttons:** Oilers and Dodgers open their channel page; Canadiens and Packers open the guide.
- **Next:** a Jellyfin user for the wall (general, not live-TV only: shows, movies and recordings are reached through Jellyfin's own menus in the TV frame), Hermes as a second HA conversation agent (not its
  admin UI), light by day and dark at night.

### Build step 7 — House Control touch map (2026-12-19)

- **What it is:** a rendered view of each floor at `/family-wall/house`. Tapping a room zooms in and a side
  panel slides in with its lights, fans, climate, locks, garage doors and music. Owner tested lights, fans
  and locks on the live page; music and the Pi 5 are untested.
- **How it draws:** one Blender picture per floor with the lights off, plus one glow picture per light. The
  browser blends them, tinted and faded to match each light's colour and brightness. No 3D runs on the Pi.
- **Doors and windows:** 12 openings are drawn from their sensors (sliders slide, doors swing, garage doors
  lift). An offline sensor shows a dashed outline, never "closed".
- **Locks and garage doors** can be operated both ways from the wall (owner's decision); every action needs
  a second tap within 4 seconds.
- **In git:** the `house_map` integration and card (`apps/base/home-assistant/custom_components/house_map`).
  **Not in git, because this repo is public:** the floor plan, pictures and device list. They live in
  `/config/house_map` on the HA volume and are served only to logged-in users.
- **Trap:** the card's JavaScript uses `${...}`, which Flux `postBuild` tries to substitute. Its ConfigMap
  carries `kustomize.toolkit.fluxcd.io/substitute: disabled`.
- **Furniture from photos (2026-12-23, live):** the owner photographed each room from its corners and the
  main living areas were furnished in the model from those photos (low detail, read from above), then
  corrected in four review rounds. Some wall details changed too: an opening widened, a wall removed and
  window heights corrected. Rendered and published with the same checked copy. The photos, the model and
  the furniture layout stay on the Mac with the rest of the house data, never in this repo. Judge colours
  on a lights-off preview; with every light on the furniture washes out.
- **Next:** furnish the remaining rooms and the upstairs as photos come in; some furniture is hidden by the
  fixed camera angle (lowering the near walls is an option). Confirm light positions, test on the Pi.

### Build step 8 — chores per person (2026-12-19)

- **Donetick** now has an account per family member, and Home Assistant refreshes it every minute (was 15).
- **Chores page** (`/family-wall/chores`): a column per person in their calendar colour, "Up for grabs" (asks who
  did it), Done today and an add form. All cards ship with the Donetick integration.
- **Family page:** one row per person with today's chores; tapping opens the Chores page.
- **Points** are collected from day one. Rewards are undecided; once they exist in Donetick, add
  `donetick-rewards-card` to the Chores page.
- Tasks with the `Kubernetes` label stay off the wall. Guests use "Up for grabs" or one shared Guest account.

### Build step 9 — themes (2026-12-20)

- A **Themes** button on the wall switches look and Auto / Day / Night instantly. Auto follows the sun. The choice is
  stored in `input_text.wall_theme` and `input_select.wall_theme_mode`, so every screen follows it.
- Three looks ship: **Warm family**, **Glass**, **Clean modern**. Only `/family-wall` is themed.
- **One theme = one JSON file** (`apps/base/home-assistant/custom_components/wall_themes/theme-*.json`). Add more there,
  or drop a file in `/config/wall_themes/` with no restart.
- New cards: clock and weather, coloured buttons, dinner (with the Mealie photo when there is one), chores with progress.
  The sports cards are unchanged; they only take the theme's colours.
- Fonts load from Google Fonts; without internet the wall falls back to the system font.

### Build step 10 — Security, Weather and Music pages (2026-12-20)

- **Security:** live cameras, a tile per door (lock and open/closed together), leak sensors and recent activity. Every lock or
  garage move needs a second tap, and a door cannot be locked while its sensor says open. The door list stays out of this
  public repo.
- **Weather:** opened by tapping the weather beside the clock. 48 hours, 15 days, two-week trends, UV, air quality and radar.
  The browser asks Open-Meteo and the US National Weather Service directly, with the location rounded to about 10 km.
- **Music:** rooms, volumes, grouping, search, library and queue through Home Assistant's `music_assistant` actions. The small
  Kitchen player stays on the Family page and opens this page.
- The Themes button is now a small palette icon beside the clock.
- Code: `custom_components/wall_themes/wall-pages.js`, a second dashboard resource.

### Build step 11 — pages behind the tiles (2026-12-20)

- **Day:** tap a day in the calendar. One column per person, all-day events on top, add and delete events.
- **Themes:** 13 to pick from: Warm family, Glass, Clean modern, and the ten Halcyon looks (colours, fonts and corners from
  github.com/M1ck0/halcyon, MIT; `scripts/home-assistant/halcyon_to_wall_themes.py` regenerates them from its theme file).
- **Snow:** a button per mountain (Add Mountain searches about 1,900: North America and Europe from onthesnow.com / .co.uk, plus
  Japan, Korea and the southern hemisphere as a weather forecast only from open-meteo.com), new snow, depth, lifts, runs, a two-week snow chart and a
  comparison. Data: onthesnow.com, plus the resort's own feed for 16 mountains, read only when somebody looks or asks. Voice:
  `script.snow_report`. The family's mountains are stored in Home Assistant, not here.
- **Trail maps (Snow page):** each mountain's **Trail map** button opens two views.
  - *Trail map*: runs and lifts drawn from OpenStreetMap (ODbL, credited on screen). The ski area comes
    from OpenSkiMap's search, turned to its usual viewing direction; runs and lifts come from the
    public Overpass API. It's kept in Home Assistant for 30 days. Pinch or drag to zoom and pan, tap
    a run or lift for its name. Lifts show running or closed where the resort feed gives lift status.
    OpenSkiMap's own map tiles are not used (its site does not allow it).
    When the Overpass server is busy, Home Assistant keeps trying in the background for about
    2½ minutes with growing waits; the wall says the map is still coming, and a failed monthly
    refresh keeps the old map (#2943).
  - *Resort's map*: the trail map files the resort links from its own website (often a James Niehues
    painting). Only the links are kept; the file passes through Home Assistant when shown and is
    never stored or committed. The family picks the right file once and the wall remembers it.
    Sites behind a bot check (Vail Resorts: Whistler, Vail) can't be read and say so.
- **Wall PIN ("sudo"):** the wall signs in as a non-admin user. Editing or deleting chores,
  deleting calendar events, and changing the Snow mountains list or the slideshow's albums ask for a 4–8 digit PIN.
  Home Assistant checks it (`wall_themes/admin.py`, hash only, in HA storage) and unlocks that user for 3 minutes;
  5 wrong tries lock the pad for 5 minutes. Admins are never asked and set the PIN in the Themes panel. It guards
  the touch screen, not the account: the wall's login could still call those services directly.
- **Fitness:** each person's Apple Watch rings (Move, Exercise, Stand) against their own goals, the week as small rings, a
  Move streak, steps, sleep and resting heart rate, and 30 days per ring. Data: the Home Assistant iPhone app's Apple Health
  sensors (each person turns them on in the app; Apple has no cloud API). Today is live; earlier days come from Home
  Assistant's long-term statistics, so history starts when a phone's sensors were turned on. Workouts (type, time,
  calories, distance, heart rate, climb) come from Health Auto Export: each phone's REST API automation posts them to a
  Home Assistant webhook whose random address lives in Home Assistant's storage, not in git. 120 days are kept.
- **Music:** open a playlist, album or artist to see its songs; play now, play next or add to the end; drag Up next into order;
  see where each queued song came from and switch Autoplay on or off.
- **Shopping:** the Family page tile has a button per list, so items go to the list you pick (back to Grocery after 5 quiet
  minutes). Tap its heading for the full page: one tab per Mealie list (Grocery, Meal Plan, Costco, Amazon, Home Depot) plus All; a list
  made in Mealie gets a tab by itself. Add several items at once, rename, reorder, move to another list, remove, and put
  bought items back. Ingredients from the Meals page go to Meal Plan.
- **Clock:** tap the time. World clock on a map with moving day, dusk and night; alarms; timers. A ring covers every screen
  that shows the family dashboard, until Stop, Snooze or 10 minutes. Home Assistant keeps the cities, alarms and timers
  (`clock.py`, `.storage/wall_clock`; nothing personal in git) and fires the event `wall_clock_ring`. The sound comes from the
  browser, so no screen open means no sound: not a replacement for a phone alarm. City search uses Open-Meteo. Voice timers
  on the Voice PE stay on the device and do not show here.
- **Meals:** tap the dinner tile. Seven-day plan, recipes with ingredients, steps, calories and macros (when the recipe has
  them), import from a web link, ingredients to the shopping list.
- **Sports:** tap a score. League scores by day (NFL by week) and standings by wild card (NHL default), division, conference or overall, from ESPN's public feed, asked by the browser.
- **Chores:** the whole tile opens the Chores page.
- Code: `custom_components/wall_themes/wall-family.js`, a third dashboard resource. The calendar and score cards have no
  option to open a page, so the script catches their taps first.

## Revision 2 — voice, Siri and music (2026-12-12)

Prompted by NetworkChuck's build ([video](https://www.youtube.com/watch?v=qiE3QlP8YDc),
2026-11-30: Raspberry Pi 5 + Waveshare 27" touch, custom web app, a voice assistant via
`linux-voice-assistant` + a Hermes agent, a "Marauder's Map" presence floor plan, drawing board).

### What changed

| Topic | Rev 1 (June) | Rev 2 |
|---|---|---|
| HA hosting | VM/HAOS | **In-cluster** (`apps/base/home-assistant`, `hostNetwork: true`) — no add-ons; side services are their own apps |
| Voice | not planned | **Required.** Wall unit doubles as an Assist voice satellite |
| Siri | not planned | **Second front door** to the same Assist agent (iPhone / Watch / HomePod) |
| Music | not planned | **Music Assistant** — Apple Music + the QNAP library → HomePods, Apple TV, Sonos, the wall unit |
| Front end | HA dashboard | HA dashboard for v1; a custom web app (and a presence floor plan) is a possible phase 2 |
| Drawing board | markdown note card | Add a touch drawing board (most-used feature in the reference build) |
| Compute | N100 mini PC preferred | Pi 5 + mic HAT **or** N100 + USB speakerphone — choose with the audio hardware (below) |
| Screen | ViewSonic TD2760 (anti-glare MVA — see Rev 3) | Unchanged. The Waveshare 27" from the video is glossy, Amazon US is down to third-party sellers (~$560+, Dec 2026), and it's ~$200–300 over the TD2760 |

### Decision: HA is the hub for screen **and** voice

```
 Kitchen wall unit ──────────────┐        iPhone / Watch / HomePod
  (mic + speaker, satellite)     │         "Hey Siri, Assist …"
                                 ▼                 │ (HA Companion app shortcut)
                 ┌──────────── HA Assist pipeline (PREFERRED) ◄──┘
                 │ wake word (on device) → STT → agent → TTS
                 │   agent: local intents first ("lights off" ~0.5 s, works offline)
                 │          └─ fallback LLM: Spark vLLM, or Hermes (OpenAI-compatible :8642)
                 │             tools = HA's LLM API → only entities exposed to Assist
                 └───────────────────────────────────────────────
 Wall screen: HA dashboard (calendar · chores · meals · music player · drawing · Immich idle)
 Music Assistant ⇄ HA integration → AirPlay (HomePods, Apple TV, fan speakers) · Sonos · satellite
```

Why not a Hermes-first front end calling the HA API directly:
- **Latency.** Every command would go through an LLM tool loop. Local intents answer
  device commands in under a second with no LLM at all.
- **Availability.** With the Spark or Hermes down, local intents (lights, timers) still work.
- **Blast radius.** The Assist LLM only sees entities exposed to Assist, a list curated in
  `scripts/home-assistant/registry-overrides.yaml` (the printer plug is excluded;
  the front door, studio and garage doors go through `script.door_control`; the sliding-door locks are exposed by decision — see Revision 3). A Hermes agent holding a full HA token could do anything.
- **Effort.** The dashboard is configuration; the apps already have HA integrations.

A phase-2 custom front end can still call HA's conversation API (`/api/conversation/process`),
so it would talk to the same agent with the same entity scope.

### Siri as a front door

- HA Companion app → Shortcuts **Assist** action, invoked as "Hey Siri, Assist" on iPhone /
  Watch, or on HomePod via Personal Requests.
- ⚠️ The shortcut **always uses HA's preferred (default) pipeline** and can't select an agent,
  so **the LLM pipeline must be the preferred one.** Then Siri, the wall unit and the phone app
  all share one agent. If a separate agent is ever needed, the community workaround is a
  shortcut that dictates text → `POST /api/conversation/process` with an `agent_id` → speaks the reply.
- ⚠️ One report says audioOS 26.4 HomePod minis wouldn't run custom shortcuts by voice. Verify
  on our HomePods before relying on it.
- HomeKit bridges keep handling plain Siri device commands ("turn off the kitchen lights")
  natively. The Assist route is for questions and LLM requests.
- Answers come back as Siri speech on the device asked; they don't show on the wall screen.

### Voice pipeline components (STT/TTS/agent live since 2026-12-18 — see Revision 3)

| Piece | Choice | Where |
|---|---|---|
| Wake word | on-device (microWakeWord / openWakeWord) — custom name optional | satellite |
| STT | Wyoming **faster-whisper** | Spark GPU (fast) or cluster CPU (`base-int8` is fine for commands) |
| TTS | Wyoming **Piper** (or a nicer neural voice later) | cluster |
| Agent | HA conversation with **"prefer handling commands locally"** + OpenAI-compatible LLM | LLM = Spark vLLM (`spark-llm.spark-egress.svc:8000/v1`) or Hermes `:8642` |
| Satellite | OHF `linux-voice-assistant` (Pi) — appears in HA as an Assist satellite + media player | wall unit |

- ⚠️ **Latency:** the agent must run with thinking disabled
  (`chat_template_kwargs: {enable_thinking: false}`). Otherwise the model reasons before every
  answer. The Spark's Dec-2026 Flash-Next trial (~40 tok/s) is slow for voice, and the planned
  Qwen4-35B-A3B swap (~100+ tok/s) would help.
- Verify which HA integration supports a custom OpenAI-compatible base URL before choosing
  between the Spark and Hermes as the agent.

### Audio hardware

The reference build's ReSpeaker 2-Mic HAT and tiny speaker sounded poor in its own test, and
it has no echo cancellation, so it can't hear you while music plays. Options:
- **USB speakerphone** (Jabra Speak / Anker PowerConf class): hardware echo cancellation and
  far-field mics. Works with a Pi or an N100. **Preferred**, since the unit also plays Music
  Assistant audio.
- **ReSpeaker HAT + a small powered speaker:** cheapest, Pi-only, no echo cancellation.

### Music Assistant

- **Deploy** as its own app (`new-app`): `ghcr.io/music-assistant/server`, `hostNetwork: true`
  (AirPlay/Sonos discovery and streaming, same reason HA runs that way), config PVC on
  ceph-rbd with `backup: daily` + `backup-engine: kopia`. Add the HA core `music_assistant` integration.
- **Sources:**
  - **Apple Music:** MA's provider, signed in with the Apple ID; subscription required. MA's
    docs warn that *audio playback is not officially supported by Apple*. Treat it as best-effort.
  - **Local library:** QNAP `192.168.1.252:/QNAS/data/media/music`, mounted **read-only**.
    It's the same export as the `media` namespace's `qnap-media` volume.
- **Players:** HomePod minis ×3 + Apple TV (AirPlay), Sonos Arc / Move, Homewerks fan speakers
  (DLNA via AirConnect), the wall-unit satellite.
- **Voice:** "play <artist> in the kitchen" via Assist using MA's intents / `music_assistant.play_media`.
- **Wall:** an MA player card on the dashboard. MA's own web UI is the fallback.

### Revised build order

1. **Voice pipeline in HA first** (no hardware needed; test from the phone's Assist and the
   Siri shortcut): Piper + faster-whisper → LLM conversation agent → make it preferred.
2. **Music Assistant** (deploy, Apple Music + QNAP library, HA integration, voice play).
3. **Calendar backbone:** per-member Google Calendars + the HA integration; Donetick / Grocy /
   Mealie integrations.
4. **Dashboard** (calendar, chores, meals, MA player, drawing board, Immich idle).
5. **Hardware:** screen (Tier 1) + compute + speakerphone; kiosk (Appendix A); satellite;
   wake-on-motion (Appendix B: MQTT path; the mini PC is the MQTT client, so HA's hosting doesn't matter).
6. *(Phase 2, optional)* custom front end / presence floor plan via HA's API.

## Goal

Replicate (and exceed) a commercial Skylight Calendar: a wall-mounted touchscreen in a
high-traffic spot (kitchen/mudroom) showing a shared family calendar, per-person chores,
shopping list, meals, weather, and a photo-frame screensaver — with no subscription and
no vendor lock-in.

## Decisions (locked)

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Calendar backend | **Google Calendar** | Best two-way HA sync, per-member calendars work out of the box |
| Display hardware | **27–32" capacitive touch monitor + mini PC** | True big-Skylight feel, 10-point touch; reference build scaled up |
| Chore/task split | **Donetick = assigned chores · Grocy = pantry/shopping/maintenance · DumbDo = scratchpad** | One source of truth per type; avoids competing task lists on screen |
| Meal planning | **Mealie = recipes + meal plan** (already deployed, mostly unused) | This project is the reason to finally use it; Grocy keeps pantry stock + shopping list |

## Architecture

```
                 ┌─────────────────────────────────────┐
                 │  Wall touchscreen (27–32") + mini PC │
                 │  Chrome kiosk → HA dashboard URL      │
                 └───────────────┬─────────────────────┘
                                 │ (LAN / WiFi)
                 ┌───────────────▼─────────────────────┐
                 │   Home Assistant (in-cluster — hub)   │
                 │   Lovelace "Skylight" dashboard       │
                 └──┬────────┬────────┬────────┬────────┘
                    │        │        │        │
        Google Cal ─┘   │    │    │    └─ Immich (photo screensaver)
        (2-way sync)    │    │    └─ Donetick (assigned chores + complete buttons)
                 Grocy ─┘    └─ Mealie (recipes + meal plan)
            (pantry/shopping/
             maintenance chores)
```

*(Rev 2: HA now runs in-cluster — see [Revision 2](#revision-2--voice-siri-and-music-2026-12-12).)* The touchscreen is a
dumb client pointed at the HA dashboard. New supporting apps go into the K8s cluster via the
**`new-app` skill** (two-Kustomization split + kopiur backups).

## Home Assistant dashboard

> A ready-to-adapt Lovelace template lives in
> [`docs/skylight-calendar-dashboard.yaml`](skylight-calendar-dashboard.yaml) — composed
> build, with a legend of entity IDs to replace.

Build the Lovelace view to look like a Skylight. Two assembly options:

1. **Purpose-built:** [Skylight Calendar Card](https://community.home-assistant.io/t/skylight-calendar-card-a-family-friendly-schedule-card/981221) (HACS) — closest out-of-the-box look.
2. **Composed (more control):** Week Planner Card + Bubble Cards + Config Template Card + Button Card, as in the [reference DIY build](https://community.home-assistant.io/t/diy-family-calendar-skylight/844830).

### HACS cards / components

- **Week Planner Card** — main calendar grid + weather (composed option)
- **Skylight Calendar Card** — alternative all-in-one family calendar card
- **Bubble Cards** — tappable per-person filter chips + pop-ups
- **Config Template Card** — dynamic per-member calendar filtering
- **Button Card** — oversized "add event" / "mark chore done" buttons
- **kiosk-mode** — hide HA header/sidebar for the appliance look
- **Browser Mod** — navigation + screen control from automations

### HA integrations to enable

- **Google Calendar** — two-way, one calendar per family member
- **Grocy** (`custom-components/grocy`) — pantry stock, shopping list, tasks; + FamousWolf tasks/chores card
- **Mealie** (HA core `mealie` integration) — today's/this week's meal plan as a calendar/todo entity
- **Donetick** (`djryner/donetick_integration`) — sensor per chore + complete buttons; drives the per-person chore strip
- **Fully Kiosk** (optional, only if a tablet is added later) — motion/camera for wake-on-approach

### Dashboard sections (layout sketch)

- **Top:** week/month calendar, per-person color coding, tap-to-add-event
- **Left rail:** today's agenda + weather
- **Right rail:** Donetick assigned chores (per person), Grocy shopping list + expiring items, Mealie "what's for dinner"
- **Footer:** markdown family note board (or DumbPad if deployed)
- **Idle:** Immich slideshow screensaver (wake on touch / motion)

## Apps: roles & gaps

| App | Role on the wall | Status |
|-----|------------------|--------|
| Google Calendar | Event source (2-way) | **Add** — create per-member calendars + HA integration |
| Mealie | Recipes + weekly meal plan (shown on the wall) | Already deployed (`apps/base/mealie/`), mostly unused — this project activates it |
| Grocy | Pantry stock, shopping list, household-maintenance chores | Already self-hosted |
| Donetick | Assigned recurring family chores (kid-facing strip, points) | Already self-hosted |
| DumbDo | Quick scratch to-dos (no native HA integration — iframe or skip on wall) | Already self-hosted |
| Immich | Photo-frame screensaver when idle | Already self-hosted — reuse slideshow share |
| DumbPad | *Optional* family message board / notes | **Not deployed** — `new-app` it, or just use a HA markdown card instead |

No critical app is missing — Google Calendar is the one genuinely new piece. Mealie is
already present (just needs using). DumbPad is the only optional new deploy, and a HA
markdown card covers the same "leave a note" need without it.

### Mealie ↔ Grocy overlap

> **Superseded 2026-12-18:** Mealie owns the shopping list and Grocy is out of HA (Revision 3 →
> Decisions → App roles). Kept for history.

Both can do recipes, meal plans, and shopping lists — keep one owner per function to avoid
drift on the wall display:

- **Mealie:** recipe library + weekly meal plan (the family-facing "what's for dinner" card).
- **Grocy:** pantry stock + the single shopping list (it has the mature HA integration and
  low-stock → shopping-list automation). Mealie's meal-plan ingredients can feed Grocy's list
  manually, or just keep them independent at first.

## Hardware

**Path chosen: 27–32" capacitive touch monitor + mini PC.**

- **Display:** 27" capacitive touch monitor (e.g. ViewSonic TD2760, Iiyama ProLite T2755) or
  a 32" panel. Capacitive / 10-point touch (avoid resistive). Landscape for week view.
- **Compute:** small mini PC or Raspberry Pi 5 running Chrome in kiosk mode. Mini PC preferred
  for snappier rendering on a large panel; a spare thin client works.
- **Mounting:** flush wall mount + recessed low-voltage box for power/HDMI/USB-touch cable
  management. Plan in-wall power and a cable chase before purchase.
- **Wake-on-approach:** mmWave or PIR sensor → HA automation → Browser Mod screen on/off (or
  monitor DPMS via the mini PC). Keeps the panel dark/idle until someone walks up.
- **Touch wiring:** USB cable from monitor → mini PC for the touch digitizer (separate from
  video). Confirm the chosen monitor exposes USB touch on Linux/Windows.

## Bills of materials (3 tiers)

> **Superseded 2026-12-19:** parts are ordered (Revision 3 → Build step 5). Prices here are out of date.

All three are **27–32" capacitive touch monitor + small fanless mini PC** running Chromium
(or Chrome on Windows) in kiosk mode, pointed at the HA dashboard. Prices are ballpark USD,
mid-2026.

### Tier 1 — Value (recommended starting point) · ~$450–550

| Part | Pick | ~Price | Notes |
|------|------|--------|-------|
| Display | **ViewSonic TD2760** 27" 1080p, 10-pt PCAP | $300–400 | HDMI/DP/VGA, VESA, Win/**Linux**/Chrome/Android; USB touch |
| Compute | **Beelink S12 Pro** or **MeLE Quieter 4C** (Intel N100, 16GB/512GB) | $130–170 | MeLE is fanless/silent; both sip power for 24/7 |
| Mount | Low-profile VESA fixed wall mount + recessed power/cable box | $30–60 | Plan in-wall power before buying |

Best bang-for-buck and the closest match to the reference DIY build, just bigger. 1080p at
27" is sharp enough at wall-viewing distance.

### Tier 2 — Flush in-wall / 32" · ~$900–1,200

| Part | Pick | ~Price | Notes |
|------|------|--------|-------|
| Display | **Mimo M32080C-OF** 32" open-frame PCAP, VESA-200 | $700–900 | Open-frame = clean flush in-wall mount (no bezel); HDMI |
| Compute | **ASUS ExpertCenter PN42** (N100/N200, fanless) | $250–350 | Kiosk/signage-rated, tidy single box behind the wall |
| Mount | In-wall recessed enclosure + open-frame bracket | $80–150 | Open-frame needs a custom recess/trim |

Pick this if you want the big, built-into-the-wall "appliance" look rather than a monitor on a bracket.

### Tier 3 — Always-on / industrial (24/7 duty) · ~$1,300–1,900

| Part | Pick | ~Price | Notes |
|------|------|--------|-------|
| Display | **Elo 2702L** 27" or **faytech FT27TMCAPOB** (24/7-rated PCAP) | $600–1,100 | Industrial duty cycle, bundled Linux touch drivers, no burn-in worry |
| Compute | **MITXPC MES-N100DC** fanless industrial mini PC | $300–450 | Wide-temp, 24/7-rated, DC-powered |
| Mount | Industrial VESA / recessed enclosure | $100–200 | |

Overkill for most homes, but the right call if the panel is on 24/7 and you don't want to
manage screensaver/dimming carefully.

### Selection notes (apply to any tier)

- **Capacitive (PCAP), not resistive** — you want multi-touch swipe/pinch, glove-free.
- **Matte / anti-glare IPS** — kitchens and mudrooms have glare; gloss is unreadable.
- **Touch is a separate USB cable** from video (HDMI/DP) — confirm Linux USB-touch support
  if driving with a Pi/Linux mini PC (Tier 1/2 picks all list Linux drivers). A Windows mini
  PC sidesteps driver questions, as the reference build did.
- **Burn-in / longevity:** consumer monitors (Tier 1) aren't rated for 24/7 — use the Immich
  screensaver + DPMS dimming and wake-on-motion so the panel isn't showing a static UI all day.
- **Resolution:** 1080p is fine at 27–32" wall distance; only go 4K if it'll be viewed up close.
- **Compute:** Intel **N100/N150**, 8–16GB RAM is plenty for a Chromium kiosk. Run Debian +
  Chromium `--kiosk`, or Windows + Chrome kiosk like the reference. Fanless preferred (silent,
  no dust intake behind a wall).

## Open items / next steps

> Rev 2: superseded by the [revised build order](#revised-build-order). Kept for detail.

1. Pick the physical mount location and confirm in-wall power + cable routing.
2. Choose the specific 27–32" touch monitor (verify Linux USB-touch support if using a Pi/mini PC).
3. Create per-family-member Google Calendars and wire the HA Google Calendar integration.
4. Build the Lovelace view (start with Skylight Calendar Card; fall back to composed cards).
5. Add Donetick + Grocy + Mealie HA integrations and the chore/shopping/meal cards (Mealie is already running — just wire it in and start populating recipes).
6. Wire Immich slideshow as the idle screensaver + a motion sensor for wake-on-approach.
7. *(Optional)* deploy DumbPad via the `new-app` skill — or skip it and use a HA markdown note card.

## Appendix A — Mini-PC kiosk setup (Debian + Chromium)

Minimal Debian, autologin to a bare X session that launches Chromium full-screen at the HA
dashboard. No desktop environment.

### 1. Base packages

```bash
sudo apt update
sudo apt install --no-install-recommends \
  xserver-xorg xinit x11-xserver-utils openbox chromium unclutter
```

`x11-xserver-utils` provides `xset` (DPMS control). `unclutter` hides the mouse cursor.

### 2. Autologin on tty1

```bash
sudo systemctl edit getty@tty1
```
```ini
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin kiosk --noclear %I $TERM
```

### 3. Start X on login — `~/.bash_profile`

```bash
# ~kiosk/.bash_profile
if [ -z "$DISPLAY" ] && [ "$(tty)" = "/dev/tty1" ]; then
  exec startx -- -nocursor
fi
```

### 4. X session — `~/.xinitrc`

```bash
#!/bin/sh
xset -dpms        # let HA control the screen, not X's idle timer...
xset s off        # ...so disable X's own blanking
xset s noblank
unclutter -idle 0 &
openbox-session &

# Chromium kiosk. First run only: launch without --kiosk once to log into HA,
# then the profile persists the session cookie.
exec chromium \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --check-for-update-interval=31536000 \
  --autoplay-policy=no-user-gesture-required \
  --app="https://home-assistant.lab.mainertoo.com/lovelace-family/calendar"
```

### 5. Auth

Chromium persists the HA login cookie in its profile, so a one-time interactive login is
enough. For a fully hands-off rebuild, instead use a long-lived access token appended as
`?access_token=...` — but treat that URL as a secret (don't commit it).

### 6. Touch calibration

If touch axes are swapped/inverted, calibrate with `xinput_calibrator` and drop the resulting
matrix into `/etc/X11/xorg.conf.d/`. Most PCAP USB panels work without this.

## Appendix B — Wake-on-motion (screen on approach, off when idle)

A motion sensor (Zigbee PIR or mmWave presence) wakes the panel; after a few idle minutes it
sleeps. Because the panel is driven by the Linux mini PC, **HA toggles the screen by sending a
command to the mini PC**, not to the monitor directly. Two control paths:

### Path A — MQTT (recommended: no HA→device SSH, survives reboots)

On the mini PC, a tiny service subscribes to an MQTT topic and runs `xset`:

```bash
sudo apt install --no-install-recommends mosquitto-clients
```
`/usr/local/bin/kiosk-screen.sh`:
```bash
#!/bin/sh
export DISPLAY=:0
mosquitto_sub -h <MQTT_BROKER> -u kiosk -P '<pw>' -t 'kiosk/screen' | while read -r cmd; do
  case "$cmd" in
    on)  xset dpms force on  ;;
    off) xset dpms force off ;;
  esac
done
```
Run it as a systemd service (`After=graphical.target`, `Restart=always`). HA publishes `on`/`off`
to `kiosk/screen` via the `mqtt.publish` action.

### Path B — SSH command_line (simpler, but HA needs a key + known_hosts)

In HA `configuration.yaml` (HAOS: add the key under `/config` and reference it):
```yaml
shell_command:
  kiosk_screen_on:  "ssh -i /config/.ssh/kiosk -o StrictHostKeyChecking=accept-new kiosk@<ip> 'DISPLAY=:0 xset dpms force on'"
  kiosk_screen_off: "ssh -i /config/.ssh/kiosk -o StrictHostKeyChecking=accept-new kiosk@<ip> 'DISPLAY=:0 xset dpms force off'"
```

### The automation (works with either path)

```yaml
# Wake the panel the instant motion/presence is detected
- alias: Kiosk - wake on approach
  triggers:
    - trigger: state
      entity_id: binary_sensor.kitchen_presence   # mmWave preferred (no re-trigger gaps)
      to: "on"
  actions:
    - action: mqtt.publish        # Path A
      data: { topic: "kiosk/screen", payload: "on" }
    # - action: shell_command.kiosk_screen_on   # Path B alternative

# Sleep the panel after 5 min with no presence
- alias: Kiosk - sleep when idle
  triggers:
    - trigger: state
      entity_id: binary_sensor.kitchen_presence
      to: "off"
      for: "00:05:00"
  actions:
    - action: mqtt.publish
      data: { topic: "kiosk/screen", payload: "off" }
```

### Optional — Immich photo-frame before sleep

Instead of going straight to black, switch the dashboard to a full-screen Immich slideshow as a
screensaver, then sleep later. Use `browser_mod.navigate` (or a second Chromium tab) to point
at an Immich shared-album slideshow URL on a longer idle timer, and DPMS-off only overnight.

> **mmWave vs PIR:** prefer an mmWave presence sensor for this — PIR drops to "off" when you
> stand still (cooking, eating), which would sleep the screen in your face. mmWave holds
> presence while you're stationary.

## Sources

- [Skylight Calendar? I Built My Own (and It's Better) — NetworkChuck (2026-11-30)](https://www.youtube.com/watch?v=qiE3QlP8YDc) · [the-burrow](https://github.com/theNetworkChuck/the-burrow) · [linux-voice-assistant](https://github.com/OHF-Voice/linux-voice-assistant)
- [Assist on Apple devices — Home Assistant](https://www.home-assistant.io/voice_control/apple)
- [Talk to your HA Voice Assistant via Siri (agent workaround) — HA Community](https://community.home-assistant.io/t/talk-to-your-ha-voice-assistant-via-siri/905997)
- [WTH can't we choose a voice pipeline on iOS/Siri Shortcuts — HA Community](https://community.home-assistant.io/t/wth-cant-we-choose-a-voice-pipeline-on-ios-siri-shortcuts/805035)
- [Music Assistant — Apple Music provider](https://www.music-assistant.io/music-providers/apple-music/) · [HA Music Assistant integration](https://www.home-assistant.io/integrations/music_assistant)
- [I built a Skylight calendar clone thanks to Home Assistant — XDA](https://www.xda-developers.com/i-built-a-skylight-calendar-clone-thanks-to-home-assistant/)
- [DIY Family Calendar (Skylight) — HA Community](https://community.home-assistant.io/t/diy-family-calendar-skylight/844830)
- [Skylight Calendar Card — HA Community](https://community.home-assistant.io/t/skylight-calendar-card-a-family-friendly-schedule-card/981221)
- [Donetick HA integration — djryner/donetick_integration](https://github.com/djryner/donetick_integration)
- [Grocy custom integration — custom-components/grocy](https://github.com/custom-components/grocy)
- [Grocy tasks/chores card — FamousWolf/grocy-tasks-chores](https://github.com/FamousWolf/grocy-tasks-chores)
- [DumbWare suite (DumbDo/DumbPad) — Noted](https://noted.lol/dumbware-io/)
- [Fully Kiosk Browser integration — Home Assistant](https://www.home-assistant.io/integrations/fully_kiosk/)
- [Family Dashboard – Home Assistant vs Magic Mirror — Planet4](https://www.planet4.se/family-dashboard-home-assistant-vs-magic-mirror/)
- [27–31" touchscreen for in-wall build — HA Community](https://community.home-assistant.io/t/27-31-touchscreen-for-visualization-build-in-wall/575402)
