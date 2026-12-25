/* wall-themes — switchable looks for the family wall dashboard.
 * Engine: applies the chosen theme (CSS variables) to /family-wall* only; every other
 * dashboard keeps the normal Home Assistant look. Themes are data (see __init__.py):
 * adding one never needs a change here.
 * On the wall a tap outside a text box takes its focus, so the on-screen keyboard hides.
 * Cards: wall-clock-card, wall-nav-card (opens the theme picker), wall-dinner-card,
 * wall-people-card.
 * The choice lives in two helpers, so every screen follows it and automations can set it.
 * The wall screen itself (the non-admin "Family Wall" login) also gets: no HA header or sidebar on
 * any /family-wall page, a floating back button on every sub-page (hold it, or any empty spot, to show the HA bar
 * for 30 s), no frosted-glass blur (on the Pi's GPU it doubled frame times), and a bubble showing what the
 * wall's voice satellite heard and answered. localStorage "wall-screen" = "1"/"0" overrides.
 * Home background: an optional Immich photo behind the Home page only (picked in the Themes panel, kept by
 * media_source.py, shared by every screen); every other page keeps the theme's own background. */
const PATH = "/family-wall", THEME = "input_text.wall_theme", MODE = "input_select.wall_theme_mode", CACHE = "wall-themes-last";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const getHass = () => document.querySelector("home-assistant")?.hass;
const getPanel = () => document.querySelector("home-assistant")?.shadowRoot?.querySelector("home-assistant-main")?.shadowRoot?.querySelector("ha-panel-lovelace");

/* ---------- engine ---------- */
const W = { themes: [], pick: null, on: null, fonts: new Set() };
const WALL_USER = "Family Wall";
const isWall = () => { const o = localStorage.getItem("wall-screen"); return o ? o === "1" : getHass()?.user?.name === WALL_USER; };

/** A theme's tokens as CSS variables: --wt-* for the wall's own cards, the rest for HA's and others'. */
function variables(theme, night) {
  const t = theme[night ? "night" : "day"], s = theme.shape, font = `${theme.font?.family ? `"${theme.font.family}", ` : ""}system-ui, sans-serif`;
  const v = { "--wt-font": font, "--wt-mode": night ? "night" : "day", "--wt-warm": night ? "#E8763F" : "#C8501A", "--wt-cool": night ? "#5B9BE0" : "#2F6FB0", "--wt-ink": night ? "48%, #fff" : "62%, #000" };
  for (const [k, x] of Object.entries(t)) v[`--wt-${k.replace(/_/g, "-")}`] = x;
  for (const [k, x] of Object.entries(s)) v[`--wt-${k.replace(/_/g, "-")}`] = x;
  Object.assign(v, {
    "--lovelace-background": t.bg, "--view-background": t.bg, "--primary-background-color": t.solid, "--secondary-background-color": t.solid,
    "--primary-text-color": t.text, "--secondary-text-color": t.muted, "--disabled-text-color": t.muted, "--primary-color": t.accent, "--accent-color": t.accent,
    "--card-background-color": t.solid, "--ha-card-background": t.card, "--ha-card-border-radius": s.radius, "--ha-card-box-shadow": t.shadow,
    "--ha-card-border-width": t.border_width || "0px", "--ha-card-border-color": t.border_color || "transparent", "--divider-color": t.track,
    "--app-header-background-color": t.solid, "--app-header-text-color": t.text, "--app-header-border-bottom": "none",
    "--state-icon-color": t.muted, "--ha-heading-card-title-color": t.text, "--ha-heading-card-subtitle-color": t.muted,
    "--ha-color-form-background": t.column, "--ha-color-form-background-hover": t.column, "--ha-color-text-primary": t.text, "--ha-color-text-secondary": t.muted,
    "--input-fill-color": t.column, "--input-ink-color": t.text, "--input-label-ink-color": t.muted, "--mdc-text-field-fill-color": t.column, "--mdc-theme-primary": t.accent,
    "--ha-font-family-body": font, "--ha-font-family-heading": font, "--primary-font-family": font, "--paper-font-common-base_-_font-family": font, "--mdc-typography-font-family": font,
    "--mush-card-primary-font-weight": "700", "--mush-icon-border-radius": s.icon_radius, "font-family": font, color: t.text,
    "color-scheme": night ? "dark" : "light",
  }, theme.extra || {}, t.extra || {});
  const blur = v["--ha-card-backdrop-filter"];
  if (isWall() && blur && blur !== "none") {          // see a solid-ish card instead of a blurred one
    v["--ha-card-backdrop-filter"] = "none";
    v["--ha-card-background"] = String(v["--ha-card-background"]).replace(/rgba\(([^)]+),\s*(0?\.\d+)\)/, (m, rgb, a) => `rgba(${rgb}, ${Math.max(+a, 0.82)})`);
  }
  return v;
}

/** The calendar card hard-codes its colours, so it gets a stylesheet of its own (survives its re-renders). */
const CALENDAR = `
.calendar-container{--schedule-hour-line-color:var(--wt-track);color:var(--wt-text);background:var(--wt-card)!important}
.calendar-container .calendar-body::before{background:transparent!important}
@media(min-width:900px){.calendar-container .week-compact-container{grid-template-columns:repeat(auto-fit,minmax(100px,1fr))!important}}
.calendar-container .header{background:transparent!important}.calendar-container .header *:not(option):not(.weather-svg-icon *){color:var(--wt-text)}
.calendar-container :is(.header,.header-compact)::before,.calendar-container :is(.header,.header-compact){background:transparent!important}
.calendar-container .header-weather{display:none!important}
.calendar-container .view-mode-select{background:transparent!important}
.calendar-container .view-mode-buttons,.calendar-container .header button,.calendar-container .nav-button,.calendar-container .today-button{background:var(--wt-column)!important;border-color:transparent!important;border-radius:var(--wt-event-radius)!important}
.calendar-container .calendar-badges{background:transparent!important;border:0!important}
.calendar-container .week-compact-container{background:transparent!important;border:0!important;gap:var(--wt-column-gap)!important;padding:0 16px 16px}
.calendar-container .week-day-column{background:var(--wt-column)!important;border-radius:var(--wt-column-radius);padding:14px 9px;color:var(--wt-text)!important}
.calendar-container .week-day-column.today{background:var(--wt-today)!important}
.calendar-container .week-day-header{background:transparent!important;border-bottom-color:transparent!important;margin-bottom:4px!important;padding-bottom:6px!important}
.calendar-container .week-day-name,.calendar-container .week-day-date{background:transparent!important}
.calendar-container .week-day-name{color:var(--wt-muted)!important;font-size:16px!important;text-transform:none;letter-spacing:0;font-weight:700}
.calendar-container .week-day-date{color:var(--wt-text)!important;font-size:32px!important;font-weight:var(--wt-weight)}
.calendar-container .today .week-day-name,.calendar-container .today .week-day-date{color:var(--wt-accent)!important}
.calendar-container .forecast-temperatures,.calendar-container .empty-state,.calendar-container .month-year,.calendar-container .day-number{color:var(--wt-muted)!important}
.calendar-container .empty-state{background:transparent!important}
.calendar-container .week-compact-event,.calendar-container .event{border-radius:var(--wt-event-radius)!important}
.calendar-container .week-compact-event-title{font-weight:700}
.calendar-container :is(.day-cell,.day-header,.week-standard-container,.week-standard-day-column,.week-standard-day-header,.all-day-events,.time-slot-label,.month-week-number-header,.month-week-number-cell){background:var(--wt-column)!important;color:var(--wt-text)!important;border-color:var(--wt-track)!important}
.calendar-container :is(.week-standard-day-name,.week-standard-day-date):not(.today *){background:transparent!important;color:var(--wt-text)!important}
.calendar-container .day-cell.other-month{opacity:.55}
daylight-calendar-card[data-wall-open] .header-title-wrap{cursor:pointer}
daylight-calendar-card[data-wall-open] .header-title::after{content:"";display:inline-block;width:.75em;height:.75em;margin-left:.45em;vertical-align:-.04em;background:currentColor;opacity:.45;
 -webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10,21V19H6.41L10.91,14.5L9.5,13.09L5,17.59V14H3V21H10M14.5,10.91L19,6.41V10H21V3H14V5H17.59L13.09,9.5L14.5,10.91Z'/%3E%3C/svg%3E") center/contain no-repeat;
 mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10,21V19H6.41L10.91,14.5L9.5,13.09L5,17.59V14H3V21H10M14.5,10.91L19,6.41V10H21V3H14V5H17.59L13.09,9.5L14.5,10.91Z'/%3E%3C/svg%3E") center/contain no-repeat}`;
const FLAT = `.calendar-container :is(.week-compact-event,.event){background-image:none!important;--combine-left-offset:0px!important}`;
const CONTRAST = `.calendar-container .week-day-column:not(:last-child){border-right:1px solid var(--wt-track)}`;
const sheet = (css) => { const x = new CSSStyleSheet(); x.replaceSync(css); return x; };
const base = sheet(CALENDAR), perTheme = sheet("");

function findAll(root, name, out = []) {
  for (const e of root.querySelectorAll("*")) { if (e.localName === name) out.push(e); else if (e.shadowRoot) findAll(e.shadowRoot, name, out); }
  return out;
}
function skinCalendars(panel, theme, night) {
  for (const c of findAll(panel.shadowRoot, "daylight-calendar-card")) {
    const r = c.shadowRoot || c.getRootNode(), key = `${theme.id}/${night}`;
    if (!r.adoptedStyleSheets || !c._config) continue;
    // Home's title opens the Calendar page (wall-family.js). The card has no shadow root of its own: these sheets sit in
    // its section's root, so the icon rule selects the card element, not :host.
    c.toggleAttribute("data-wall-open", location.pathname === PATH + "/home");
    if (!r.adoptedStyleSheets.includes(base)) r.adoptedStyleSheets = [...r.adoptedStyleSheets, base, perTheme];
    if (c._wallTheme === key && c._isDarkMode === night) continue;
    try {                                                                  // card internals: losing this only loses event tints
      const e = theme.events || {};
      c._config = { ...c._config, event_color_mode: e.style === "solid" ? "classic" : "left-tint", event_tint_opacity: night ? 45 : 72 };
      c.applyThemeMode(night ? "dark" : "light"); c.render(); c._wallTheme = key;
    } catch (err) { c._wallTheme = key; console.warn("wall-themes: calendar not fully themed", err); }
  }
}
function unskin(panel) {
  for (const k of W.on?.keys || []) panel.style.removeProperty(k);
  W.on = null; BG.on = null;
}
function chosen() {
  const st = getHass()?.states || {}, last = JSON.parse(localStorage.getItem(CACHE) || "{}");
  const id = W.pick?.id || st[THEME]?.state || last.id, mode = W.pick?.mode || st[MODE]?.state || last.mode || "Auto";
  const theme = W.themes.find((t) => t.id === id) || W.themes[0];
  const night = mode === "Night" || (mode !== "Day" && st["sun.sun"]?.state === "below_horizon");
  return { theme, mode, night };
}
function apply() {
  const panel = getPanel(); if (!panel) return;
  const here = location.pathname === PATH || location.pathname.startsWith(PATH + "/") || location.pathname.startsWith(PATH + "-");
  chrome(here);
  if (!here || !W.themes.length) { if (W.on) unskin(W.on.panel); return; }
  const { theme, mode, night } = chosen(), key = `${theme.id}/${night}/${W.rev}/${isWall()}`;
  if (W.on?.key !== key || W.on.panel !== panel) {
    if (W.on) unskin(W.on.panel);
    const v = variables(theme, night);
    for (const [k, x] of Object.entries(v)) panel.style.setProperty(k, x);
    W.on = { key, panel, keys: Object.keys(v), vars: v };
    perTheme.replaceSync((theme.events?.style === "bar" ? "" : FLAT) + (theme.shape.column_lines ? CONTRAST : "") + (theme.calendar_css || ""));
    if (theme.font?.url && !W.fonts.has(theme.font.url)) {
      W.fonts.add(theme.font.url);
      document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: theme.font.url }));
    }
    localStorage.setItem(CACHE, JSON.stringify({ id: theme.id, mode }));
    window.dispatchEvent(new CustomEvent("wall-theme-changed"));
  }
  background(panel, night); bgLoad();
  skinCalendars(panel, theme, night);
}
/* ---------- Home page background: one Immich photo, Home only ---------- */
const BG = { photo: undefined, url: null, at: 0, busy: false, on: null };
const isHome = () => location.pathname === PATH + "/home" || location.pathname === PATH;
async function bgLoad(force) {
  if (BG.busy || (!force && Date.now() - BG.at < 300e3)) return;        // every 5 min: another screen may have changed it
  const h = getHass(); if (!h?.connection) return; BG.busy = true; BG.at = Date.now();
  try {
    const { photo } = await h.connection.sendMessagePromise({ type: "wall_photos/background" });
    if (photo !== BG.photo) {
      let url = null;
      if (photo) { const [u, a] = photo.split("|"), r = await h.fetchWithAuth(`/immich/${u}/${a}/preview/image/jpeg`); if (r.ok) url = URL.createObjectURL(await r.blob()); }
      if (BG.url) URL.revokeObjectURL(BG.url);
      BG.photo = photo; BG.url = url; apply();
      window.dispatchEvent(new CustomEvent("wall-background-changed"));
    }
  } catch (e) { console.warn("wall-themes: background not loaded", e); } finally { BG.busy = false; }
}
function background(panel, night) {
  // A veil in the theme's own mood keeps the cards' text readable over any photo.
  const veil = night ? "rgba(0,0,0,.42)" : "rgba(255,255,255,.22)";
  const want = isHome() && BG.url ? `linear-gradient(${veil},${veil}), url("${BG.url}") center / cover no-repeat` : null;
  const key = `${W.on.key}|${want}`; if (BG.on === key) return; BG.on = key;
  for (const k of ["--lovelace-background", "--view-background"]) panel.style.setProperty(k, want || W.on.vars[k]);
}
async function loadThemes() {
  const h = getHass(); if (!h) return;
  const r = window.__wallThemesDev || await h.fetchWithAuth("/api/wall_themes").then((x) => (x.ok ? x.json() : []));
  if (r.length) { W.themes = r; W.rev = (W.rev || 0) + 1; }
}
async function choose(p) {
  const now = chosen(); W.pick = { id: now.theme.id, mode: now.mode, ...p }; apply();          // shown at once, saved behind it
  const h = getHass(), mine = W.pick;
  try {
    if (p.id && h.states[THEME]) await h.callService("input_text", "set_value", { entity_id: THEME, value: p.id });
    if (p.mode && h.states[MODE]) await h.callService("input_select", "select_option", { entity_id: MODE, option: p.mode });
    if (h.states[THEME]) setTimeout(() => { if (W.pick === mine) W.pick = null; }, 1500);
  } catch (e) { W.pick = null; console.warn("wall-themes: could not save the choice", e); }
}
(async function start() {
  while (!getHass()?.states || !getPanel()) await new Promise((r) => setTimeout(r, 150));
  try { await loadThemes(); } catch (e) { console.warn("wall-themes: no themes loaded", e); }
  let n = 0;
  setInterval(async () => { if (!W.themes.length && ++n % 20 === 0) await loadThemes().catch(() => {}); apply(); }, 500);
  window.addEventListener("location-changed", () => apply()); apply();
})();

/* ---------- the way back ----------
 * Wall pages visited since Home, so back returns where you came from (Calendar → Day → back = Calendar).
 * Going to the page before the current one counts as a step back and shortens the trail. */
const TRAIL = JSON.parse(sessionStorage.getItem("wall-trail") || "[]");
const page = (u) => (u || "").split("?")[0];
function step() {
  const here = location.pathname + location.search;
  if (!location.pathname.startsWith(PATH)) return;
  if (location.pathname === PATH + "/home" || location.pathname === PATH) TRAIL.splice(0, TRAIL.length, here);
  else if (page(TRAIL.at(-1)) === location.pathname) TRAIL[TRAIL.length - 1] = here;   // same page, other day/tab
  else if (page(TRAIL.at(-2)) === location.pathname) { TRAIL.pop(); TRAIL[TRAIL.length - 1] = here; }
  else if (TRAIL.at(-1) !== here) { TRAIL.push(here); if (TRAIL.length > 20) TRAIL.splice(1, 1); }
  sessionStorage.setItem("wall-trail", JSON.stringify(TRAIL));
}
window.addEventListener("location-changed", step); step();

/* ---------- wall screen: no HA header or sidebar ---------- */
// WallPanel hides them only on the views it runs on; this covers every wall page. The style matches
// WallPanel's own, and a reveal also lifts WallPanel's copy (it puts it back on its next activation).
const CHROME = { until: 0 };
const HIDE_CSS = ".header, app-toolbar, div.toolbar{display:none!important}hui-view-container, #view{min-height:100vh!important;margin-top:0!important;padding-top:0!important}";
function chrome(here) {
  const hide = here && isWall() && Date.now() > CHROME.until, shown = here && isWall() && !hide;
  let moved = false;
  const root = getPanel()?.shadowRoot?.querySelector("hui-root")?.shadowRoot;
  if (root) {
    const s = root.getElementById("wall-chrome");
    if (hide && !s) { root.append(Object.assign(document.createElement("style"), { id: "wall-chrome", textContent: HIDE_CSS })); moved = true; }
    if (!hide && s) { s.remove(); moved = true; }
    const wp = shown && root.getElementById("wallpanel-toolbar-visibility");
    if (wp) { wp.remove(); moved = true; }
  }
  // Sidebar: stylesheets, not inline styles. WallPanel resets the sidebar's inline styles on every page change, and
  // re-hiding after it showed the sidebar sliding in for ~200 ms; an !important sheet never lets it show.
  const main = document.querySelector("home-assistant")?.shadowRoot?.querySelector("home-assistant-main");
  const drawer = main?.shadowRoot?.querySelector("ha-drawer")?.shadowRoot;
  if (drawer) {
    for (const [root, css] of [[drawer, ".sidebar-shell, aside{opacity:0!important;max-width:0!important;border:0!important;transition:none!important}"],
                               [main.shadowRoot, ":host{--ha-sidebar-width:0px!important;--mdc-drawer-width:0px!important}"]]) {
      const s = root.getElementById("wall-chrome-side");
      if (hide && !s) { root.append(Object.assign(document.createElement("style"), { id: "wall-chrome-side", textContent: css })); moved = true; }
      if (!hide && s) { s.remove(); moved = true; }
    }
    const aside = drawer.querySelector(".sidebar-shell") || drawer.querySelector("aside");
    if (shown && aside?.style.maxWidth === "0px") {                // a reveal also lifts WallPanel's inline hiding (on Home)
      Object.assign(aside.style, { opacity: 1, maxWidth: "" });
      main.style.removeProperty("--ha-sidebar-width"); main.style.removeProperty("--mdc-drawer-width"); moved = true;
    }
  }
  if (moved) window.dispatchEvent(new Event("resize"));
  backButton(hide && location.pathname !== PATH + "/home" && location.pathname !== PATH);
}

/* The bar (and HA's own back arrow) is hidden, so sub-pages get this instead. Tap: the view's back_path
 * (Home). Hold 1 s: show the HA bar for 30 s. Bottom-left is the one corner free on every wall page. */
const BACK_SVG = '<svg viewBox="0 0 24 24" width="30" height="30"><path fill="currentColor" d="M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z"/></svg>';
function backButton(show) {
  let b = document.getElementById("wall-back");
  if (!show) { if (b) b.style.display = "none"; return; }
  if (!b) {
    b = Object.assign(document.createElement("button"), { id: "wall-back", innerHTML: BACK_SVG, title: "Back (hold: show the Home Assistant bar)" });
    b.setAttribute("aria-label", "Back");
    Object.assign(b.style, { position: "fixed", left: "20px", bottom: "20px", width: "68px", height: "68px", borderRadius: "50%", border: "0", zIndex: 900,
      display: "grid", placeItems: "center", color: "#fff", background: "rgba(20, 24, 36, 0.62)", boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)",
      cursor: "pointer", touchAction: "none", WebkitTapHighlightColor: "transparent", padding: "0" });
    // Act on the button's own click, never on pointerup: the browser sends the tap's click after pointerup, and if
    // the page changed under the finger it lands there (Home's "Open TV guide" launched Jellyfin).
    let timer = null, held = false;
    const cancel = () => { clearTimeout(timer); timer = null; b.style.transform = ""; };
    b.addEventListener("pointerdown", (e) => {
      e.stopPropagation(); held = false; b.style.transform = "scale(0.92)";
      timer = setTimeout(() => { held = true; timer = null; b.style.transform = "scale(1.12)"; }, 1000);
    });
    b.addEventListener("pointerleave", cancel); b.addEventListener("pointercancel", () => { cancel(); held = false; });
    // On a touch screen Chromium turns a long press into a context menu (and may cancel the pointer before the
    // 1 s timer): that event is the hold.
    b.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); cancel(); held = true; reveal(); });
    const reveal = () => { if (!held) return; held = false; showBar(); };
    b.addEventListener("pointerup", (e) => {
      e.stopPropagation(); cancel();
      if (held) setTimeout(reveal, 400);                                // a long press may send no click; wait out one that does
    });
    b.addEventListener("click", (e) => {
      e.stopPropagation(); e.preventDefault();
      if (held) { reveal(); return; }
      const here = location.pathname.slice(PATH.length + 1).split("/")[0];
      const view = getPanel()?.lovelace?.config?.views?.find((v) => v.path === here);
      history.pushState(null, "", TRAIL.at(-2) || view?.back_path || PATH + "/home"); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    });
    document.body.append(b);
  }
  b.style.display = "grid";
}
function showBar() { CHROME.until = Date.now() + 30000; apply(); }
// No right-click menu on the wall (outside text boxes); a long press on an empty spot (no card, button or
// drawing under it) shows the HA bar, so it can be reached on Home too, which has no back button.
const INTERACTIVE = new Set(["ha-card", "button", "a", "input", "textarea", "select", "canvas", "ha-textfield", "ha-icon-button", "mwc-button", "ha-button"]);
window.addEventListener("contextmenu", (e) => {
  if (!isWall() || !location.pathname.startsWith(PATH)) return;
  const path = e.composedPath();
  if (path.some((el) => el.isContentEditable || ["INPUT", "TEXTAREA"].includes(el.tagName))) return;
  e.preventDefault();
  if (!path.some((el) => el.localName && (INTERACTIVE.has(el.localName) || el.getAttribute?.("role") === "button"))) showBar();
}, true);
window.addEventListener("pointerdown", (e) => {                 // using the bar keeps it up
  if (isWall() && Date.now() < CHROME.until && (e.clientX < 260 || e.clientY < 64)) CHROME.until = Date.now() + 30000;
}, { capture: true, passive: true });

/* ---------- the wall's voice: what it heard and what it said ----------
 * The wall's microphone is a TECHO5 satellite (an Echo Dot). While it is busy, a bubble at the bottom of every
 * wall page shows "Listening…", then the words it heard, then the reply, and fades a few seconds after it goes
 * idle (longer for a longer reply). Tap it to close it. The text comes from the satellite's own "last heard" and
 * "last reply" sensors, counted only once they change after the turn began, so an old answer is never shown. */
const VOICE = { sat: "assist_satellite.family_wall_voice_assist_satellite", heard: "sensor.family_wall_voice_last_heard", reply: "sensor.family_wall_voice_last_reply" };
const BUBBLE = { turn: 0, idleAt: 0, closed: 0, last: "" };
const fresh = (s) => (s && s.state && !["unknown", "unavailable"].includes(s.state) && Date.parse(s.last_updated) >= BUBBLE.turn ? s.state.trim() : "");
function voiceBubble() {
  const st = getHass()?.states, sat = st?.[VOICE.sat]?.state;
  let b = document.getElementById("wall-voice");
  const hide = () => { if (b && b.style.opacity !== "0") { b.style.opacity = "0"; b.style.transform = "translate(-50%, 12px)"; b.style.pointerEvents = "none"; } };
  if (!st || !sat || !isWall() || !location.pathname.startsWith(PATH)) return hide();
  if (window.wallVoiceQuiet > Date.now()) { BUBBLE.last = sat; BUBBLE.closed = BUBBLE.turn = Date.now(); return hide(); }   // the Intercom page is recording on the satellite
  const busy = ["listening", "processing", "responding"].includes(sat);
  if (busy && BUBBLE.last !== "listening" && sat === "listening") BUBBLE.turn = Date.now() - 1500;   // a new turn (follow-ups too)
  if (busy) BUBBLE.idleAt = 0; else if (BUBBLE.last && BUBBLE.last !== sat && !BUBBLE.idleAt) BUBBLE.idleAt = Date.now();
  BUBBLE.last = sat;
  if (!BUBBLE.turn || BUBBLE.closed > BUBBLE.turn) return hide();
  const heard = fresh(st[VOICE.heard]), reply = fresh(st[VOICE.reply]);
  const linger = 5000 + Math.min(15000, reply.split(/\s+/).length * 250);
  if (!busy && (!BUBBLE.idleAt || Date.now() - BUBBLE.idleAt > linger || (!heard && !reply))) return hide();
  if (!b) {
    b = Object.assign(document.createElement("div"), { id: "wall-voice" });
    b.setAttribute("role", "status"); b.setAttribute("aria-live", "polite");
    Object.assign(b.style, { position: "fixed", left: "50%", bottom: "28px", transform: "translate(-50%, 12px)", zIndex: 950, maxWidth: "min(1100px, 70vw)",
      minWidth: "320px", padding: "18px 26px", borderRadius: "26px", color: "#fff", background: "rgba(20, 24, 36, 0.86)", boxShadow: "0 8px 28px rgba(0, 0, 0, 0.35)",
      font: "500 22px/1.35 var(--wt-font, Roboto, sans-serif)", opacity: "0", transition: "opacity .25s, transform .25s", pointerEvents: "none" });
    b.addEventListener("click", () => { BUBBLE.closed = Date.now(); hide(); });
    document.head.append(Object.assign(document.createElement("style"), { textContent:
      "#wall-voice .who{font-size:15px;letter-spacing:.06em;text-transform:uppercase;opacity:.6;margin-bottom:4px}#wall-voice .you{opacity:.8;font-style:italic}" +
      "#wall-voice .ans{font-size:26px;margin-top:10px}#wall-voice .dots::after{content:'';animation:wall-voice-dots 1.2s steps(4) infinite}" +
      "@keyframes wall-voice-dots{0%{content:''}25%{content:'.'}50%{content:'..'}75%{content:'...'}}" }));
    document.body.append(b);
  }
  const html = sat === "listening" ? `<div class="dots">Listening</div>`
    : `<div class="who">You said</div><div class="you">${heard ? "\u201c" + esc(heard) + "\u201d" : "\u2026"}</div>` +
      (reply ? `<div class="ans">${esc(reply)}</div>` : busy ? `<div class="ans dots">Thinking</div>` : "");
  if (b.dataset.html !== html) { b.innerHTML = html; b.dataset.html = html; }
  b.style.opacity = "1"; b.style.transform = "translate(-50%, 0)"; b.style.pointerEvents = "auto";
}
setInterval(voiceBubble, 250);

/* ---------- on-screen keyboard ---------- */
// Onboard (the Pi's keyboard) shows while a text box has focus and hides when it loses it, but a tap
// on the page around it doesn't take focus away. So on the wall, a tap anywhere that isn't a text
// box (or the button that sends it) lets go of the focused one, and the keyboard goes away.
const TYPING = (el) => el && (el.isContentEditable || el.tagName === "TEXTAREA" ||
  (el.tagName === "INPUT" && !/^(button|checkbox|radio|range|submit|reset|color|file|image)$/.test(el.type)));
function deepFocus() { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; }
document.addEventListener("pointerdown", (e) => {
  if (!isWall() || !location.pathname.startsWith(PATH)) return;
  const f = deepFocus(); if (!TYPING(f)) return;
  const path = e.composedPath();
  if (path.includes(f) || path.some((n) => TYPING(n))) return;
  // a button in the same form or card as the box (Add, Announce) still gets its click first
  const card = path.find((n) => n instanceof HTMLElement && n.shadowRoot && n.shadowRoot.contains(f));
  setTimeout(() => { if (deepFocus() === f) f.blur(); }, card ? 150 : 0);
}, true);

/* ---------- theme picker ---------- */
function openPicker() {
  document.querySelector("wall-theme-picker")?.remove();
  document.body.append(document.createElement("wall-theme-picker"));
  loadThemes().then(() => document.querySelector("wall-theme-picker")?.draw()).catch(() => {});   // picks up new drop-in files
}
class Picker extends HTMLElement {
  connectedCallback() {
    this.attachShadow({ mode: "open" }); this._bye = () => this.remove(); this._key = (e) => e.key === "Escape" && this.remove();
    this._re = () => this.draw(); window.addEventListener("wall-theme-changed", this._re); window.addEventListener("wall-background-changed", this._re); bgLoad(true);
    window.addEventListener("location-changed", this._bye); window.addEventListener("keydown", this._key); this.draw(); this.bump(); this.albums();
  }
  disconnectedCallback() { Object.values(this._th || {}).forEach((u) => u && URL.revokeObjectURL(u)); this._th = {}; window.removeEventListener("wall-background-changed", this._re);
    clearTimeout(this._t); window.removeEventListener("wall-theme-changed", this._re); window.removeEventListener("location-changed", this._bye); window.removeEventListener("keydown", this._key); }
  bump() { clearTimeout(this._t); this._t = setTimeout(() => this.remove(), 90000); }
  get ws() { return document.querySelector("home-assistant")?.hass?.connection; }
  async albums() { try { [this._al, this._st] = await Promise.all([this.ws.sendMessagePromise({ type: "wall_photos/albums" }), window.wallPin.status()]); } catch (e) { this._al = null; } this.draw(); }   // the slideshow's Immich albums
  async pick(id) {
    const A = this._al, a = A.find((x) => x.id === id); if (a.on && A.filter((x) => x.on).length === 1) return;   // keep at least one
    if (!(await window.wallPin.ask("change the photo albums"))) return;
    a.on = !a.on; this.draw(); this.ws?.sendMessagePromise({ type: "wall_photos/set", albums: A.filter((x) => x.on).map((x) => x.id) }).catch(() => {});
  }
  /* Home background picker: album → photos (Immich thumbnails, fetched with the screen's login) → tap one. */
  async bgAlbum(id) {
    this._bga = id; this._bgp = null; this._bgn = 48; this.draw();
    try { this._bgp = await this.ws.sendMessagePromise({ type: "wall_photos/photos", album: id }); } catch (e) { this._bgp = []; }
    this.draw(); this.thumbs();
  }
  async thumbs() {
    const h = getHass(), th = (this._th ||= {}), todo = (this._bgp || []).slice(0, this._bgn).filter((p) => !(p.id in th));
    for (let i = 0; i < todo.length; i += 8) {
      await Promise.all(todo.slice(i, i + 8).map(async (p) => {
        th[p.id] = null; const [u, a] = p.id.split("|");
        try { const r = await h.fetchWithAuth(`/immich/${u}/${a}/thumbnail/image/jpeg`); if (r.ok) th[p.id] = URL.createObjectURL(await r.blob()); } catch (e) {}
      }));
      if (!this.isConnected) return; this.draw();
    }
  }
  async setBg(photo) {
    if (!(await window.wallPin.ask(photo ? "change the Home background" : "restore the default background"))) return;
    try { await this.ws.sendMessagePromise({ type: "wall_photos/background_set", photo }); } catch (e) { console.warn("wall-themes: background not saved", e); return; }
    this._bga = null; this._bgp = null; await bgLoad(true); this.draw();
  }
  bgHtml() {
    const cur = BG.url ? `<div class="bgnow"><img src="${BG.url}" alt="Current Home background"><div><b>Custom photo</b><p>Shown behind the Home page only.</p>
      <div class="al"><button data-bgr="1"><ha-icon icon="mdi:restore"></ha-icon>Restore default background</button></div></div></div>` : `<p>The Home page uses the theme's own background.</p>`;
    let pick = `<div class="al">${(this._al || []).map((a) => `<button data-bga="${esc(a.id)}" class="${this._bga === a.id ? "on" : ""}"><ha-icon icon="mdi:image-album"></ha-icon>${esc(a.name)}</button>`).join("")}</div>`;
    if (this._bga) {
      const P = this._bgp, th = this._th || {};
      pick += !P ? `<p>Loading photos…</p>` : !P.length ? `<p>No photos in this album.</p>`
        : `<div class="ph">${P.slice(0, this._bgn).map((p) => `<button data-bgp="${esc(p.id)}" aria-label="${esc(p.name)}" class="${p.id === BG.photo ? "on" : ""}" ${th[p.id] ? `style="background-image:url('${th[p.id]}')"` : ""}></button>`).join("")}</div>` +
          (P.length > this._bgn ? `<div class="al"><button data-bgm="1"><ha-icon icon="mdi:dots-horizontal"></ha-icon>Show more (${P.length - this._bgn})</button></div>` : "");
    }
    return `<h3>Home background</h3>${cur}<p>${BG.url ? "Pick another photo" : "Pick a photo"} from an album to put it behind the Home page. Needs the wall PIN.</p>${pick}`;
  }
  mini(t, part) {
    const p = t[part], s = t.shape, dot = (c) => `<i style="flex:1;height:11px;border-radius:${s.event_radius === "8px" ? "3px" : "6px"};background:${c}"></i>`;
    return `<div class="m" style="background:${esc(p.bg)};background-size:cover;color:${esc(p.text)}"><b>${part === "day" ? "Day" : "Night"}</b>
      <div class="r">${["#E58A2B", "#4C9F70", "#8E6BBF"].map(dot).join("")}</div>
      <div class="c" style="background:${esc(p.card)};border-radius:${s.radius === "18px" ? 8 : 13}px">${["#3D7EA6", "#E07A5F", "#8E6BBF", "#4C9F70"].map((c) => `<span style="background:${esc(p.column)}">${dot(c)}</span>`).join("")}</div></div>`;
  }
  draw() {
    if (!W.themes.length || !this.shadowRoot) return;
    const { theme, mode } = chosen();
    for (const [k, x] of Object.entries(W.on?.vars || {})) this.style.setProperty(k, x);
    const top = this.shadowRoot.getElementById("p")?.scrollTop || 0;
    this.shadowRoot.innerHTML = `<style>
:host{position:fixed;inset:0;z-index:9;font-family:var(--wt-font);color:var(--wt-text)}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
button{font:inherit;color:inherit;border:0;cursor:pointer;text-align:left}button:focus-visible{outline:3px solid var(--wt-accent);outline-offset:3px}
#bg{position:absolute;inset:0}
#p{position:absolute;right:24px;top:24px;bottom:24px;width:min(880px,calc(100% - 48px));padding:24px;border-radius:30px;background:var(--wt-solid);box-shadow:0 20px 70px rgba(0,0,0,.4);overflow-y:auto}
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}h2{margin:0;font-size:30px;font-weight:var(--wt-weight)}
#x{width:52px;height:52px;border-radius:50%;background:var(--wt-track);display:grid;place-items:center}
.seg{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px;border-radius:20px;background:var(--wt-track);margin-bottom:20px}
.seg button{height:54px;border-radius:15px;background:transparent;font-size:19px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px}.seg .on{background:var(--wt-button);color:var(--wt-button-text)}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px}.t{display:block;width:100%;padding:12px;border-radius:24px;background:var(--wt-column);border:3px solid transparent}.t.on{border-color:var(--wt-accent)}
.t strong{display:flex;justify-content:space-between;align-items:center;font-size:21px;margin:10px 6px 2px}.t small{display:block;font-size:16px;color:var(--wt-muted);margin:0 6px 2px}
.al{display:flex;flex-wrap:wrap;gap:10px}.al button{min-height:54px;padding:0 18px;border-radius:27px;background:var(--wt-track);font-size:18px;font-weight:700;display:inline-flex;align-items:center;gap:8px}.al .on{background:var(--wt-button);color:var(--wt-button-text)}h3{margin:26px 6px 12px;font-size:22px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.m{border-radius:15px;padding:10px;overflow:hidden}.m b{font-size:15px}.m .r{display:flex;gap:5px;margin:7px 0}
.c{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:6px;height:62px}.c span{display:flex;align-items:flex-start;padding:4px;border-radius:5px}
p{font-size:16px;color:var(--wt-muted);margin:4px 6px 0}
.bgnow{display:flex;gap:16px;align-items:center;padding:12px;border-radius:22px;background:var(--wt-column);margin-bottom:10px}.bgnow img{width:220px;height:124px;object-fit:cover;border-radius:14px}.bgnow b{font-size:19px;margin:0 6px}.bgnow .al{margin-top:10px}
.ph{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:8px;margin:12px 0}.ph button{aspect-ratio:1;border-radius:12px;background:var(--wt-track) center/cover no-repeat;border:3px solid transparent}.ph .on{border-color:var(--wt-accent)}</style><div id="bg"></div>
<div id="p" role="dialog" aria-label="Themes"><header><h2>Themes</h2><button id="x" aria-label="Close"><ha-icon icon="mdi:close"></ha-icon></button></header>
<div class="seg">${[["Auto", "mdi:theme-light-dark"], ["Day", "mdi:weather-sunny"], ["Night", "mdi:weather-night"]].map(([m, i]) => `<button data-m="${m}" class="${m === mode ? "on" : ""}" aria-pressed="${m === mode}"><ha-icon icon="${i}"></ha-icon>${m}</button>`).join("")}</div>
<div class="g">${W.themes.map((t) => `<button class="t ${t.id === theme.id ? "on" : ""}" data-t="${esc(t.id)}" aria-pressed="${t.id === theme.id}"><div class="pair">${this.mini(t, "day")}${this.mini(t, "night")}</div><strong>${esc(t.name)}${t.id === theme.id ? '<ha-icon icon="mdi:check-circle"></ha-icon>' : ""}</strong><small>${esc(t.description)}</small></button>`).join("")}</div>
<p>Auto switches at sunrise and sunset. Every screen showing this dashboard follows your choice.</p>
${this._al?.length || BG.url ? this.bgHtml() : ""}${this._al?.length ? `<h3>Photo albums</h3><div class="al">${this._al.map((a) => `<button data-al="${esc(a.id)}" class="${a.on ? "on" : ""}" aria-pressed="${a.on}"><ha-icon icon="mdi:${a.on ? "check-circle" : "circle-outline"}"></ha-icon>${esc(a.name)}</button>`).join("")}</div><p>The slideshow shows the albums that are on. An album appears here when it is shared in Immich with the wall's Immich account. Changes show within 10 minutes. Needs the wall PIN.</p>` : ""}${this._st?.admin ? `<h3>Wall PIN</h3><div class="al"><button data-pin="1"><ha-icon icon="mdi:lock-reset"></ha-icon>${this._st.pin_set ? "Change the wall PIN" : "Set a wall PIN"}</button></div><p>Asked on the wall before editing chores, deleting calendar events, or changing the Snow mountains or photo albums. You are an admin here, so this screen never asks.</p>` : ""}</div>`;
    const $ = (q) => this.shadowRoot.querySelectorAll(q);
    $("#bg, #x").forEach((e) => (e.onclick = this._bye));
    $("[data-m]").forEach((e) => (e.onclick = () => { this.bump(); choose({ mode: e.dataset.m }); this.draw(); }));
    $("[data-t]").forEach((e) => (e.onclick = () => { this.bump(); choose({ id: e.dataset.t }); this.draw(); }));
    $("[data-al]").forEach((e) => (e.onclick = () => { this.bump(); this.pick(e.dataset.al); }));
    $("[data-pin]").forEach((e) => (e.onclick = async () => { this.bump(); if (await window.wallPin.set()) this.albums(); }));
    $("[data-bga]").forEach((e) => (e.onclick = () => { this.bump(); this.bgAlbum(e.dataset.bga); }));
    $("[data-bgp]").forEach((e) => (e.onclick = () => { this.bump(); this.setBg(e.dataset.bgp); }));
    $("[data-bgm]").forEach((e) => (e.onclick = () => { this.bump(); this._bgn += 48; this.draw(); this.thumbs(); }));
    $("[data-bgr]").forEach((e) => (e.onclick = () => { this.bump(); this.setBg(null); }));
    if (top) this.shadowRoot.getElementById("p").scrollTop = top;      // redraws (thumbnails arriving) keep the place
  }
}

/* ---------- the wall PIN: a short "sudo" for grown-up actions (checked by the server, admin.py) ---------- */
const hassConn = () => document.querySelector("home-assistant")?.hass?.connection;
window.wallPin = {
  status: () => hassConn().sendMessagePromise({ type: "wall_admin/status" }),
  async ask(why) {                                                     // true once this screen may do it
    let s; try { s = await this.status(); } catch (e) { return false; }
    if (s.unlocked) return true;
    return new Promise((done) => { const p = document.createElement("wall-pin-pad"); Object.assign(p, { why, mode: s.pin_set ? "unlock" : "none", done }); document.body.append(p); });
  },
  set() { return new Promise((done) => { const p = document.createElement("wall-pin-pad"); Object.assign(p, { why: "set a new wall PIN", mode: "set", done }); document.body.append(p); }); },
  lock: () => hassConn().sendMessagePromise({ type: "wall_admin/lock" }),
};
class PinPad extends HTMLElement {
  connectedCallback() {
    this.attachShadow({ mode: "open" }); this.pin = ""; this.first = null;
    for (const [k, x] of Object.entries(W.on?.vars || {})) this.style.setProperty(k, x);
    this._key = (e) => { if (/^\d$/.test(e.key)) this.press(e.key); else if (e.key === "Backspace") this.press("back"); else if (e.key === "Enter") this.press("ok"); else if (e.key === "Escape") this.end(false); };
    window.addEventListener("keydown", this._key); this.draw(this.mode === "none" ? "No wall PIN is set yet. A parent can set one in the Themes panel, signed in as an admin." : this.mode === "set" ? "Choose 4 to 8 digits." : `Enter the PIN to ${this.why}.`);
  }
  disconnectedCallback() { window.removeEventListener("keydown", this._key); }
  end(ok) { this.remove(); this.done?.(ok); }
  draw(msg, bad) {
    const K = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "ok"];
    this.shadowRoot.innerHTML = `<style>:host{position:fixed;inset:0;z-index:20;display:grid;place-items:center;background:rgba(0,0,0,.5);font-family:var(--wt-font);color:var(--wt-text)}*{box-sizing:border-box}
button{font:inherit;color:inherit;border:0;cursor:pointer;touch-action:manipulation}#bg{position:fixed;inset:0}#b{position:relative;width:min(420px,calc(100% - 40px));padding:26px;border-radius:30px;background:var(--wt-solid,#222);box-shadow:0 20px 70px rgba(0,0,0,.45);text-align:center}
h2{margin:0 0 6px;font-size:26px;display:flex;align-items:center;justify-content:center;gap:10px}p{margin:0 0 16px;font-size:17px;color:var(--wt-muted);min-height:44px}p.bad{color:#E0533D;font-weight:700}
#d{display:flex;justify-content:center;gap:14px;height:24px;margin-bottom:18px}#d i{width:18px;height:18px;border-radius:50%;border:2px solid var(--wt-muted)}#d i.f{background:var(--wt-text);border-color:var(--wt-text)}
#k{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}#k button{height:74px;border-radius:24px;background:var(--wt-track,#8884);font-size:30px;font-weight:700;display:grid;place-items:center;--mdc-icon-size:30px}#k .ok{background:var(--wt-button);color:var(--wt-button-text)}#x{margin-top:16px;height:54px;width:100%;border-radius:27px;background:none;font-size:18px;font-weight:700;color:var(--wt-muted)}</style>
<div id="bg"></div><div id="b" role="dialog" aria-label="Wall PIN"><h2><ha-icon icon="mdi:lock"></ha-icon>${this.mode === "set" ? (this.first ? "Enter it again" : "New wall PIN") : "Wall PIN"}</h2><p class="${bad ? "bad" : ""}">${esc(msg)}</p>
${this.mode === "none" ? "" : `<div id="d">${Array.from({ length: Math.max(4, this.pin.length) }, (_, i) => `<i class="${i < this.pin.length ? "f" : ""}"></i>`).join("")}</div><div id="k">${K.map((k) => `<button data-k="${k}" class="${k === "ok" ? "ok" : ""}" aria-label="${k === "back" ? "Delete" : k === "ok" ? "Done" : k}">${k === "back" ? '<ha-icon icon="mdi:backspace-outline"></ha-icon>' : k === "ok" ? '<ha-icon icon="mdi:check"></ha-icon>' : k}</button>`).join("")}</div>`}
<button id="x">${this.mode === "none" ? "OK" : "Cancel"}</button></div>`;
    this.shadowRoot.querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => this.press(b.dataset.k)));
    this.shadowRoot.getElementById("x").onclick = () => this.end(false);
    this.shadowRoot.getElementById("bg").onclick = () => this.end(false);
    this._msg = msg; this._bad = bad;
  }
  async press(k) {
    if (this.mode === "none" || this._busy) return;
    if (k === "back") this.pin = this.pin.slice(0, -1); else if (/^\d$/.test(k) && this.pin.length < 8) this.pin += k;
    if (k !== "ok") return this.draw(this._msg, this._bad);
    if (this.pin.length < 4) return this.draw("At least 4 digits.", true);
    if (this.mode === "set") {
      if (!this.first) { this.first = this.pin; this.pin = ""; return this.draw("Same digits once more."); }
      if (this.first !== this.pin) { this.first = null; this.pin = ""; return this.draw("Those were different. Start again.", true); }
      try { await hassConn().sendMessagePromise({ type: "wall_admin/set_pin", pin: this.pin }); return this.end(true); } catch (e) { return this.draw(e?.message || "Could not save it.", true); }
    }
    this._busy = true; let r; try { r = await hassConn().sendMessagePromise({ type: "wall_admin/unlock", pin: this.pin }); } catch (e) { r = { ok: false }; } this._busy = false; this.pin = "";
    if (r.ok) return this.end(true);
    this.draw(r.wait ? `Too many tries. Wait ${Math.ceil(r.wait / 60)} minutes.` : r.no_pin ? "No wall PIN is set yet." : `Wrong PIN.${r.tries_left ? ` ${r.tries_left} tries left.` : ""}`, true);
  }
}

/* ---------- cards (the bigger pages are in wall-pages.js) ---------- */
const CSS = `:host{display:block;height:100%}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
ha-card,.plain{font-family:var(--wt-font,inherit);color:var(--wt-text,var(--primary-text-color))}button{font:inherit;color:inherit;border:0;cursor:pointer;touch-action:manipulation}
button:focus-visible{outline:3px solid var(--wt-accent,var(--primary-color));outline-offset:2px}small{color:var(--wt-muted,var(--secondary-text-color));font-weight:600}
.h{display:flex;align-items:center;gap:9px;font-size:18px;font-weight:700;color:var(--wt-muted,var(--secondary-text-color))}`;
class Base extends HTMLElement {
  setConfig(c) { this._c = c; this._key = null; if (!this.shadowRoot) this.attachShadow({ mode: "open" }); }
  set hass(h) { this._h = h; this._update(); }
  _update() { if (!this._h || !this._c) return; const k = JSON.stringify(this.data()); if (k !== this._key) { this._key = k; this.shadowRoot.innerHTML = `<style>${CSS}</style>${this.html(JSON.parse(k))}`; this.bind?.(); } }
  _act(config) { this.dispatchEvent(new CustomEvent("hass-action", { bubbles: true, composed: true, detail: { config, action: "tap" } })); }
  getCardSize() { return 2; }
}
Object.assign(Base, { CSS, esc });                                     // wall-pages.js builds on this class
class Clock extends Base {
  _update() { super._update(); const i = this.shadowRoot?.querySelector(".nx i"); if (i) i.textContent = window.wallTime?.next()?.text || ""; }   // a countdown must not redraw the buttons under a finger
  connectedCallback() { this._t = setInterval(() => this._update(), 1000); this._sub(); }
  disconnectedCallback() { clearInterval(this._t); this._un?.then((f) => f()).catch(() => {}); this._un = null; }
  set hass(h) { this._h = h; this._update(); this._sub(); }
  _sub() {
    if (this._un || !this._h || !this.isConnected || !this._c?.weather) return;
    this._un = this._h.connection.subscribeMessage((m) => { this._f = m.forecast?.[0]; this._update(); }, { type: "weather/subscribe_forecast", forecast_type: "daily", entity_id: this._c.weather });
    this._un.catch(() => { });
  }
  data() {
    const d = new Date(), l = this._h.locale?.language || "en", tz = this._h.config.time_zone, w = this._h.states[this._c.weather];
    return { t: d.toLocaleTimeString(l, { hour: "numeric", minute: "2-digit", timeZone: tz }), d: d.toLocaleDateString(l, { weekday: "long", month: "long", day: "numeric", timeZone: tz }),
      pal: !!this._c.themes, xb: (this._c.buttons || []).map((b) => [b.icon, b.name]), go: !!this._c.clock_action, nx: window.wallTime?.next()?.icon, w: w && w.state !== "unavailable" ? { s: w.state, n: Math.round(w.attributes.temperature), hi: this._f?.temperature, lo: this._f?.templow } : null };
  }
  html({ t, d, w, pal, xb, go, nx }) {
    const icon = { "clear-night": "night", partlycloudy: "partly-cloudy", exceptional: "cloudy-alert" }[w?.s] || w?.s;
    return `<style>.plain{display:flex;justify-content:space-between;align-items:center;height:100%;padding:0 8px}b{font-weight:var(--wt-weight,700);letter-spacing:-1px;line-height:1.05}.t{font-size:52px}small{font-size:21px;display:block}
.w{display:flex;align-items:center;gap:12px;background:none;text-align:left;padding:4px 10px;border-radius:20px}.w:active{background:var(--wt-track)}.s{display:flex;align-items:center;gap:22px}.rb{width:56px;height:56px;border-radius:var(--wt-icon-radius,50%);display:grid;place-items:center;background:var(--wt-card,var(--ha-card-background));box-shadow:var(--wt-shadow,none)}.rb ha-icon{--mdc-icon-size:28px}.rbs{display:flex;gap:14px}.w b{font-size:44px}.k{padding:4px 14px;margin-left:-8px;gap:22px}.w b.t{font-size:52px}.k small{font-size:21px}.nx{display:flex;align-items:center;gap:7px;padding:8px 14px;border-radius:20px;background:var(--wt-track,#8884);font-size:21px;font-weight:700;font-variant-numeric:tabular-nums}.nx i{font-style:normal}.w .nx ha-icon{--mdc-icon-size:26px}.w ha-icon{--mdc-icon-size:52px;--icon-primary-color:#E9A23B;color:#E9A23B}.w small{font-size:18px;line-height:1.25}</style>
<div class="plain"><div class="s"><${go ? 'button class="w k" aria-label="Open the clock page"' : "div"}><span><b class="t">${esc(t)}</b><small>${esc(d)}</small></span>${nx ? `<span class="nx"><ha-icon icon="mdi:${nx}"></ha-icon><i></i></span>` : ""}</${go ? "button" : "div"}>${pal || xb.length ? `<span class="rbs">${pal ? '<button id="pal" class="rb" aria-label="Themes"><ha-icon icon="mdi:palette"></ha-icon></button>' : ""}${xb.map(([icon, name], i) => `<button class="rb xb" data-i="${i}" aria-label="${esc(name)}" title="${esc(name)}"><ha-icon icon="${esc(icon)}"></ha-icon></button>`).join("")}</span>` : ""}</div>${w ? `<button class="w" aria-label="Open the weather page"><ha-icon icon="mdi:weather-${esc(icon)}"></ha-icon><b>${w.n}°</b><small>${esc(this._h.localize(`component.weather.entity_component._.state.${w.s}`) || w.s)}${w.hi != null ? `<br>${Math.round(w.hi)}° / ${Math.round(w.lo)}°` : ""}</small></button>` : ""}</div>`;
  }
  bind() {
    const q = (s) => this.shadowRoot.querySelector(s), p = q("#pal"), w = q(".w:not(.k)"), k = q(".k");
    if (p) p.onclick = openPicker;
    this.shadowRoot.querySelectorAll(".xb").forEach((b) => (b.onclick = () => this._act({ tap_action: this._c.buttons[b.dataset.i].tap_action })));
    if (k) k.onclick = () => this._act({ tap_action: this._c.clock_action });
    if (w) w.onclick = () => this._c.tap_action && this._act({ tap_action: this._c.tap_action });
  }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}
class Nav extends Base {
  data() { return this._c.buttons; }
  html(bs) {
    return `<style>:host{container-type:inline-size;height:auto}div{--b:calc(100cqw / ${bs.length});display:grid;grid-template-columns:repeat(${bs.length},minmax(0,1fr));gap:12px}
button{display:flex;align-items:center;gap:clamp(7px,calc(var(--b)*.05),13px);height:76px;padding:0 clamp(8px,calc(var(--b)*.05),16px);overflow:hidden;font-size:clamp(15px,calc(var(--b)*.094),22px);font-weight:700;white-space:nowrap;text-align:left;font-family:var(--wt-font,inherit);color:var(--wt-nav-text,var(--wt-text,inherit));border-radius:var(--wt-button-radius,16px);
background:color-mix(in srgb,var(--c) var(--wt-nav-tint,15%),var(--wt-nav-base,var(--ha-card-background,#222)));box-shadow:var(--wt-shadow,none);border:var(--wt-border-width,0px) solid var(--wt-border-color,transparent);transition:transform .12s}button:active{transform:scale(.97)}
i{--mdc-icon-size:clamp(20px,calc(var(--b)*.14),26px);width:clamp(36px,calc(var(--b)*.25),50px);height:clamp(36px,calc(var(--b)*.25),50px);flex:none;display:grid;place-items:center;color:#fff;border-radius:var(--wt-icon-radius,50%);background:var(--wt-nav-icon,color-mix(in srgb,var(--c) 88%,#000))}@container(min-width:801px) and (max-width:${bs.length * 160}px){button{flex-direction:column;justify-content:center;gap:4px;height:84px;padding:0 4px;font-size:16px}i{width:40px;height:40px}}@container(max-width:800px){div{--b:33cqw;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}</style>
<div>${bs.map((b, i) => `<button data-i="${i}" style="--c:${esc(b.color)}"><i><ha-icon icon="${esc(b.icon)}"></ha-icon></i>${esc(b.name)}</button>`).join("")}</div>`;
  }
  bind() { this.shadowRoot.querySelectorAll("button").forEach((e) => (e.onclick = () => { const b = this._c.buttons[e.dataset.i]; b.themes ? openPicker() : this._act({ tap_action: b.tap_action }); })); }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}
class Dinner extends Base {
  data() {
    const s = this._h.states[this._c.entity], a = s?.attributes || {}, today = new Date().toDateString();
    const on = a.message && a.start_time && new Date(a.start_time.replace(" ", "T")).toDateString() === today;
    const k = on ? a.message + today : null;
    if (k !== this._asked) { this._asked = k; this._img = null; if (k) this._photo(a.message); }
    return { m: on ? a.message : null, img: this._img };
  }
  async _photo(name) {                                                      // the photo is a bonus: any failure just means no photo
    if (!this._c.config_entry_id || !this._c.mealie_url) return;
    try {
      const r = await this._h.connection.sendMessagePromise({ type: "call_service", domain: "mealie", service: "get_mealplan", service_data: { config_entry_id: this._c.config_entry_id }, return_response: true });
      const x = (r.response.mealplan || []).map((p) => p.recipe).find((p) => p?.name === name && p.image && /^[0-9a-f-]+$/i.test(p.recipe_id));
      if (x) { this._img = `${this._c.mealie_url}/api/media/recipes/${x.recipe_id}/images/min-original.webp`; this._update(); }
    } catch (e) { console.debug("wall-dinner-card: no photo", e); }
  }
  html({ m, img }) {
    return `<style>ha-card{overflow:hidden;height:100%;cursor:pointer}img{display:block;width:100%;height:150px;object-fit:cover}.x{display:flex;align-items:center;gap:15px;padding:15px 18px}i{width:54px;height:54px;flex:none;border-radius:var(--wt-icon-radius,50%);display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#E9A23B,#E07A5F)}
b{display:block;font-size:23px;line-height:1.2;font-weight:var(--wt-weight,700)}small{font-size:16px}</style><ha-card role="button" tabindex="0" aria-label="Open meals">${img ? `<img src="${esc(img)}" alt="">` : ""}<div class="x">${img ? "" : '<i><ha-icon icon="mdi:silverware-fork-knife"></ha-icon></i>'}<div><small>Tonight's dinner</small><b>${m ? esc(m) : "Nothing planned yet"}</b></div></div></ha-card>`;
  }
  bind() { const i = this.shadowRoot.querySelector("img"); if (i) i.onerror = () => { this._img = null; this._update(); }; this.shadowRoot.querySelector("ha-card").onclick = () => this._c.tap_action && this._act({ tap_action: this._c.tap_action }); }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}
class People extends Base {
  data() {
    const a = this._h.states[this._c.entity]?.attributes || {}, end = new Date(); end.setHours(24, 0, 0, 0);
    return this._c.people.map((p) => ({ ...p, pts: Math.round(Number(this._h.states[p.points]?.state) || 0), done: (a.completed_tasks || []).filter((t) => t.completed_by === p.id).length,
      due: (a.tasks || []).filter((t) => t.assigned_to === p.id && (!t.next_due_date || new Date(t.next_due_date) <= end)).map((t) => t.name) }));
  }
  html(ps) {
    return `<style>ha-card{padding:16px;height:100%;cursor:pointer}.h{margin:0 4px 12px}button{display:flex;width:100%;align-items:center;gap:13px;padding:11px 13px;margin-bottom:9px;text-align:left;border-radius:var(--wt-row-radius,14px);background:color-mix(in srgb,var(--c) var(--wt-row-tint,15%),transparent)}button:last-child{margin:0}
i{width:46px;height:46px;flex:none;border-radius:var(--wt-icon-radius,50%);display:grid;place-items:center;color:#fff;font:800 22px var(--wt-font,inherit);background:color-mix(in srgb,var(--c) 88%,#000)}.x{flex:1;min-width:0}.x b{font-size:19px}.x em{float:right;font-style:normal;font-size:16px;font-weight:700;color:color-mix(in srgb,var(--c) var(--wt-ink,48%, #fff))}
small{display:block;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}u{display:block;height:7px;margin-top:6px;border-radius:9px;background:var(--wt-track,rgba(128,128,128,.3));overflow:hidden}u s{display:block;height:100%;border-radius:9px;background:var(--c)}</style>
<ha-card><div class="h"><ha-icon icon="mdi:broom"></ha-icon>Chores</div>${ps.map((p) => { const n = p.done + p.due.length; return `<button style="--c:${esc(p.color)}"><i>${p.due.length ? esc(p.name[0]) : '<ha-icon icon="mdi:check"></ha-icon>'}</i><div class="x"><em>${p.pts} pts</em><b>${esc(p.name)}</b><small>${p.due.length ? esc(p.due.join(", ")) : "All done for today"}</small><u><s style="width:${n ? (p.done / n) * 100 : 100}%"></s></u></div></button>`; }).join("")}</ha-card>`;
  }
  bind() { this.shadowRoot.querySelector("ha-card").onclick = () => this._act({ tap_action: this._c.tap_action }); }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}
for (const [n, c] of [["wall-theme-picker", Picker], ["wall-pin-pad", PinPad], ["wall-clock-card", Clock], ["wall-nav-card", Nav], ["wall-dinner-card", Dinner], ["wall-people-card", People]]) if (!customElements.get(n)) customElements.define(n, c);
