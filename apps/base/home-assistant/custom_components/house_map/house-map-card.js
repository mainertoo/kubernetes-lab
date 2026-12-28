/* house-map-card — touch map of the house for a wall screen.
 * Generic code only: the floor plan, pictures and entity list come from
 * /api/house_map/* (login required), never from this file or the git repo.
 * Locks and garage doors need a second tap to confirm, in both directions.
 * Optional turntable: a floor with `views` (pictures of the house from other angles, every 15°) turns when a finger drags
 * sideways across the map, and swings back to the first view when a room panel closes or the card goes idle.
 * A room's optional `info` list shows read-only states (a coffee machine, a mug); a "problem" sensor that is on turns its
 * room button red.
 * Optional `routines:` in the card config adds an Automations page of scripts people run by hand (Goodnight, Movies…):
 *   routines: [{ entity: script.goodnight, note: "Indoor lights off, closed doors locked" }, …]
 * A script that doesn't exist (yet) is skipped. Each needs a second tap to run. */
const ALLOWED = new Set(["lock.lock", "lock.unlock", "cover.close_cover", "cover.open_cover", "light.turn_on", "light.turn_off", "fan.turn_on", "fan.turn_off",
  "fan.set_percentage", "switch.turn_on", "switch.turn_off", "climate.set_temperature", "media_player.media_play_pause",
  "media_player.volume_set", "media_player.media_next_track", "script.turn_on"]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SWATCH = [["Warm", [255, 170, 90]], ["White", [255, 244, 229]], ["Red", [255, 50, 40]], ["Pink", [255, 70, 170]], ["Purple", [150, 70, 255]], ["Blue", [50, 110, 255]], ["Green", [60, 220, 100]]];

class HouseMapCard extends HTMLElement {
  setConfig(c) { this._c = { base: "/api/house_map/", idle_reset: 90, ...c }; this._img = {}; this._dec = {}; this._warm = new Set(); this._floor = 0; this._ang = 0; this._hold = {}; this._dimHold = {}; }
  getCardSize() { return 12; }
  set hass(h) { const first = !this._h; this._h = h; if (first) this._load(); else this._sync(); }
  // HA keeps a view's cards when the wall goes to another page and re-attaches them on the way back. disconnectedCallback
  // frees the pictures and stops syncing (_drawn = null), so a re-attached card must redraw its floor, or the map, the
  // "N on" count and an open panel stay frozen at the moment it left.
  connectedCallback() { this._tick = setInterval(() => this._clock(), 5000); if (this._m && this.$) this._setFloor(this._floor); else if (this._h && !this._m && this.shadowRoot) this._load(); }
  disconnectedCallback() { clearInterval(this._tick); clearTimeout(this._idle); clearTimeout(this._retry); Object.values(this._img).forEach((u) => URL.revokeObjectURL(u)); this._img = {}; this._dec = {}; this._warm = new Set(); if (this._m) { this._drawn = null; } }

  async _get(p) { const r = await this._h.fetchWithAuth(this._c.base + p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r; }
  async _url(p) { return (this._img[p] ??= URL.createObjectURL(await (await this._get(p)).blob())); }
  // While HA is restarting, /api/house_map answers 404 or fails until the integration is up again, so a card loaded
  // then keeps trying (5 s, then up to every 60 s) instead of showing the error until someone reloads the page.
  async _load(n = 0) {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    clearTimeout(this._retry); if (this._loading) return; this._loading = true;
    try { this._m = await (await this._get("house.json")).json(); }
    catch (e) {
      this._loading = false; if (!this.isConnected) return;   // detached: connectedCallback starts again
      const wait = Math.min(60, 5 * 2 ** n);
      this.shadowRoot.innerHTML = `<ha-card style="padding:24px">House map could not load (${esc(e.message)}). Trying again in ${wait} s…</ha-card>`;
      this._retry = setTimeout(() => this._load(n + 1), wait * 1000); return;
    }
    // each floor's views: the first is the floor itself; the others carry their own pictures and room outlines (a label
    // position is only for the view it was set in)
    for (const f of this._m.floors) f._v = (f.views?.length ? f.views : [{}]).map((v) => ({ base: v.base || f.base, layers: v.layers || f.layers, openings: v.openings || f.openings || {},
      rooms: Object.fromEntries(Object.entries(f.rooms).map(([k, r]) => [k, v.rooms?.[k] ? { ...r, ...v.rooms[k], label: v.rooms[k].label } : r])) }));
    this._loading = false; this._shell(); this._setFloor(0);
  }
  _s(id) { return this._h.states[id]; }
  _on(id) { return this._s(id)?.state === "on"; }
  _open_(id) { return ["on", "open", "opening", "closing"].includes(this._s(id)?.state); }   // contact sensors and garage doors
  _live(id) { const s = this._s(id); return s && !["unavailable", "unknown"].includes(s.state); }
  _name(id, room) {
    let n = this._m.names?.[id] || this._s(id)?.attributes.friendly_name || id;
    return n;
  }
  _call(svc, data) {
    if (!ALLOWED.has(svc)) return;                       // the only way out of this card
    const [d, s] = svc.split("."); this._h.callService(d, s, data); this._bump();
  }
  _bump() { clearTimeout(this._idle); this._idle = setTimeout(() => this._close(), this._c.idle_reset * 1000); }

  _shell() {
    this.shadowRoot.innerHTML = `<style>
:host{display:block;--glass:rgba(38,40,48,.72);--line:rgba(255,255,255,.12);--dim:rgba(255,255,255,.62);--hot:#ffb454}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;touch-action:manipulation}
button:focus-visible,input:focus-visible{outline:3px solid #7ab8ff;outline-offset:2px}
#root{touch-action:pan-y;position:relative;height:calc(100vh - var(--header-height,56px));min-height:420px;overflow:hidden;background:#16191e;color:#fff;font-family:var(--ha-font-family-body,Roboto,system-ui,sans-serif);user-select:none}
#stage{position:absolute;left:50%;top:50%;transform-origin:0 0;transition:transform .7s cubic-bezier(.3,.8,.3,1);will-change:transform}
#stage img,#stage .glow{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
.glow{background-size:100% 100%;background-blend-mode:multiply;mix-blend-mode:screen;clip-path:inset(3px);opacity:0;transition:opacity .5s}
svg{position:absolute;inset:0;width:100%;height:100%}polygon{fill:transparent;cursor:pointer}polygon:active{fill:rgba(255,255,255,.08)}
#ops{pointer-events:none}#ops g{display:none}#ops path{stroke-linejoin:round;vector-effect:non-scaling-stroke}
#ops .open .o,#ops .closed .c,#ops .na .n{display:inline}
.c path{fill:rgba(126,128,134,.9);stroke:rgba(40,43,50,.9);stroke-width:1}.n path{fill:rgba(150,150,160,.15);stroke:#b9bec9;stroke-width:2;stroke-dasharray:5 5}
.hole{fill:rgba(6,9,14,.82);stroke:var(--hot);stroke-width:3}.leaf{fill:rgba(150,180,205,.55);stroke:#e6edf5;stroke-width:1.5}.leaf.solid{fill:#a9a7a4}
.pill{position:absolute;display:flex;align-items:center;gap:8px;min-height:44px;padding:5px 14px 5px 6px;border-radius:24px;background:var(--glass);border:1px solid var(--line);transform:translate(-50%,-50%);white-space:nowrap;font-size:16px;font-weight:600;transition:opacity .3s}
.pill.mini{padding:5px}.pill small{display:block;font-size:13px;font-weight:400;color:var(--dim)}
.ic{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.1)}.ic.on{background:var(--hot);color:#221500}
.warn{color:#ff8a80!important}
.zoomed .pill{opacity:0;pointer-events:none}
#top{position:absolute;left:28px;top:20px;display:flex;gap:26px;align-items:flex-end;pointer-events:none;text-shadow:0 2px 8px #000}
#top b{display:block;font-size:38px;font-weight:500;line-height:1}#top span{font-size:15px;color:var(--dim)}
#rail{position:absolute;right:20px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:8px;padding:8px;border-radius:34px;background:var(--glass);border:1px solid var(--line);transition:opacity .3s}
#rail button{width:76px;height:68px;border-radius:26px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12px;color:var(--dim)}
#rail button.sel{background:rgba(122,184,255,.22);color:#fff}.open #rail{opacity:0;pointer-events:none}
#panel{position:absolute;right:20px;top:20px;bottom:20px;width:min(430px,calc(100% - 40px));padding:20px;border-radius:30px;background:rgba(40,42,52,.94);border:1px solid var(--line);box-shadow:0 20px 60px rgba(0,0,0,.5);overflow-y:auto;transform:translateX(110%);transition:transform .45s cubic-bezier(.3,.8,.3,1);visibility:hidden}
.open #panel{transform:none;visibility:visible}
#panel header{display:flex;align-items:center;gap:12px;margin-bottom:14px}#panel h2{margin:0;font-size:26px;font-weight:600;flex:1}#panel h2 small{display:block;font-size:15px;font-weight:400;color:var(--dim);margin-top:2px}
.ic.alert{background:#ff6b5e;color:#240300}.turning .glow{transition:none!important}
.x{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.1)!important}
h3{margin:18px 4px 8px;font-size:14px;font-weight:600;color:var(--dim);display:flex;justify-content:space-between;align-items:center}
.row{position:relative;display:flex;align-items:center;gap:12px;min-height:60px;padding:8px 14px 8px 10px;margin-bottom:8px;border-radius:20px;background:rgba(255,255,255,.07);width:100%;text-align:left;overflow:hidden}
.row.na{opacity:.45}.row .t{flex:1;min-width:0;font-size:17px}.row .t small{display:block;font-size:13px;color:var(--dim)}
.btn{min-height:44px;min-width:44px;padding:0 16px;border-radius:22px;background:rgba(255,255,255,.12)!important;font-size:15px}.btn.on{background:var(--hot)!important;color:#221500}.btn:disabled{opacity:.4}.btn.arm{background:#ff6b5e!important;color:#240300;font-weight:600}
input[type=range]{width:100%;height:44px;margin:0;accent-color:var(--hot);touch-action:pan-y}
.sw{display:flex;gap:8px;flex-wrap:wrap;width:100%}.sw button{width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,.35)}
.seg{display:flex;gap:6px}.wrap{flex-wrap:wrap}
@keyframes sp{to{transform:rotate(360deg)}}.spin{animation:sp 1.6s linear infinite}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
@media (max-width:800px){#rail{top:auto;bottom:12px;right:50%;transform:translateX(50%);flex-direction:row}#rail button{width:62px;height:58px}.pill small{display:none}.pill{font-size:12px;min-height:34px;padding:2px 10px 2px 3px}.ic{width:26px;height:26px}#top b{font-size:24px}#top{gap:16px;left:16px}}
</style><div id="root"><div id="stage"></div><div id="top"></div><nav id="rail"></nav><aside id="panel" aria-live="off"></aside></div>`;
    const $ = (i) => this.shadowRoot.getElementById(i);
    this.$ = { root: $("root"), stage: $("stage"), top: $("top"), rail: $("rail"), panel: $("panel") };
    this.$.root.addEventListener("click", (e) => this._click(e));
    this.$.panel.addEventListener("input", (e) => this._slide(e, false));
    this.$.panel.addEventListener("change", (e) => this._slide(e, true));
    // A finger that lands on a slider jumps it to that spot; if the gesture then scrolls the panel it is not a slide.
    // Note where it started, and always let the panel update again once the finger is up or the browser took over.
    this.$.panel.addEventListener("pointerdown", (e) => {
      const i = e.composedPath()[0];
      this._sl = i?.type === "range" ? { el: i, x: e.clientX, y: e.clientY, v: i.defaultValue, dx: 0, dy: 0 } : null;
    }, true);
    this.$.panel.addEventListener("pointermove", (e) => {
      const g = this._sl; if (!g) return; g.dx = Math.max(g.dx, Math.abs(e.clientX - g.x)); g.dy = Math.max(g.dy, Math.abs(e.clientY - g.y));
    }, true);
    const lift = () => setTimeout(() => {
      const g = this._sl; this._sl = null;
      if (g && this._scrolled(g)) g.el.value = g.v;                     // a scroll that started on a slider: put it back
      if (this._drag) {                                                  // the slide never finished: nothing was sent, so show the real level
        this._drag = false; if (this._dragEl) this._dragEl.value = this._dragEl.defaultValue;
        if (this._room || this._view) this._panel();
      }
    }, 0);
    for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, lift, true);
    new ResizeObserver(() => this._fit()).observe(this.$.root);
    // Turntable: a sideways drag on the map (no panel open) steps through the floor's views, one per 45 px
    this.$.root.addEventListener("pointerdown", (e) => {
      if (this._room || this._view || (this.F?._v?.length || 1) < 2 || e.composedPath().some((n) => n === this.$.panel || n === this.$.rail)) return;
      this._rot = { x: e.clientX, y: e.clientY, a: this._ang, on: false, id: e.pointerId };
    });
    this.$.root.addEventListener("pointermove", (e) => {
      const g = this._rot; if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x;
      if (!g.on) {
        if (Math.abs(dx) < 16 || Math.abs(dx) < Math.abs(e.clientY - g.y)) return;
        g.on = true; clearInterval(this._snap); this.$.root.classList.add("turning");
        try { this.$.root.setPointerCapture(e.pointerId); } catch { /* finger already gone */ }
      }
      const a = g.a - Math.round(dx / 45);
      if (a !== this._ang) { this._ang = a; this._draw(); this._bump(); }
    });
    const end = (e) => { const g = this._rot; if (!g || g.id !== e.pointerId) return; this._rot = null; if (g.on) { this._turned = Date.now(); this.$.root.classList.remove("turning"); } };
    this.$.root.addEventListener("pointerup", end); this.$.root.addEventListener("pointercancel", end);
    this._clock();
  }
  get F() { return this._m.floors[this._floor]; }
  get V() { const v = this.F._v, n = v.length; return v[((this._ang % n) + n) % n]; }
  async _setFloor(i) { this._floor = i; this._ang = 0; this._close(); await this._draw(); this._preload(); }
  async _pre(p) {   // fetched and decoded ahead, and kept decoded (the Pi has memory to spare; decoding while turning is what stutters)
    if (this._dec[p]) return; const i = new Image(); i.src = await this._url(p);
    try { await i.decode(); } catch { return; } this._dec[p] = i;
  }
  async _preload() {   // every view of this floor, one at a time, then the glows of the lights that are on
    const f = this.F; for (const v of f._v) { if (f !== this.F) return; try { await this._pre(v.base); } catch { /* fetched again when shown */ } }
    for (const e of Object.keys(f.layers).filter((x) => this._on(x))) { this._warm.add(e); for (const v of f._v) { if (f !== this.F) return; if (v.layers[e]) try { await this._pre(v.layers[e]); } catch { /* later */ } } }
  }
  _snapBack() {   // back to the first view, one step at a time the short way round
    clearInterval(this._snap); const n = this.F?._v?.length || 1, m = ((this._ang % n) + n) % n;
    if (n < 2 || !m) { this._ang = 0; return; }
    this._ang = m; const dir = m <= n / 2 ? -1 : 1; this.$.root.classList.add("turning");
    this._snap = setInterval(() => {
      this._ang += dir; if (this._ang === 0 || this._ang === n) { this._ang = 0; clearInterval(this._snap); this.$.root.classList.remove("turning"); }
      this._draw();
    }, 60);
  }
  async _draw() {
    const f = this.V, tok = (this._tok = {});
    const base = this._img[f.base] || await this._url(f.base); if (tok !== this._tok) return;
    const pts = (p) => p.map(([x, y]) => `${x * 1600},${y * 900}`).join(" ");
    const box = document.createElement("div");   // built off-screen; swapped in once its picture is decoded, so a turn never shows a blank frame
    box.innerHTML = `<img src="${base}" alt="">` + Object.keys(f.layers).map((e) => `<div class="glow" data-g="${esc(e)}"></div>`).join("") +
      `<svg viewBox="0 0 1600 900" preserveAspectRatio="none">${Object.entries(f.rooms).map(([k, r]) => `<polygon data-room="${esc(k)}" points="${pts(r.poly)}"/>`).join("")}</svg><svg id="ops" viewBox="0 0 1600 900" preserveAspectRatio="none">${Object.entries(f.openings || {}).map(([e, o], i) => {
        const P = (q) => `M${pts(q)}Z`, solid = o.kind === "hinge" || o.kind === "garage";
        return `<svg data-op="${esc(e)}" class="na"><clipPath id="cp${i}"><path d="${P(o.hole)}"/></clipPath><g class="c">${o.kind === "hinge" ? `<path d="${P(o.hole)}"/>` : ""}</g><g class="n"><path d="${P(o.hole)}"/></g>` +
          `<g class="o"><path class="hole" d="${P(o.hole)}"/><path class="leaf ${solid ? "solid" : ""}" ${o.near ? `clip-path="url(#cp${i})"` : ""} d="${P(o.leaf)}"/></g></svg>`;
      }).join("")}</svg>` +
      Object.entries(f.rooms).map(([k, r]) => `<button class="pill ${r.small ? "mini" : ""}" data-room="${esc(k)}" aria-label="${esc(r.name)}" style="left:${(r.label || r.anchor)[0] * 100}%;top:${(r.label || r.anchor)[1] * 100}%"></button>`).join("");
    try { await box.querySelector("img").decode(); } catch { /* show it anyway */ }
    if (tok !== this._tok) return;
    this.$.stage.replaceChildren(...box.childNodes);
    this._drawn = {}; this._fit(); this._sync();
  }
  _fit() {
    if (!this.$) return; const { clientWidth: W, clientHeight: H } = this.$.root, a = 16 / 9;
    const w = Math.min(W, H * a), h = w / a; let s = 1, cx = 0.5, cy = 0.5, ox = W / 2;
    const r = this._room && this.V.rooms[this._room];
    if (r) {
      const xs = r.poly.map((p) => p[0]), ys = r.poly.map((p) => p[1]), side = W > 800 ? 450 : 0, rw = (Math.max(...xs) - Math.min(...xs)) * w, rh = (Math.max(...ys) - Math.min(...ys)) * h;
      s = Math.max(1.15, Math.min(2.6, 0.82 * Math.min((W - side) / rw, H / rh))); [cx, cy] = r.anchor; ox = (W - side) / 2;
    }
    Object.assign(this.$.stage.style, { width: w + "px", height: h + "px", transform: `translate(${ox - W / 2 - cx * w * s}px,${-cy * h * s}px) scale(${s})` });
    this.$.root.classList.toggle("zoomed", !!r);
  }
  _clock() {
    if (!this.$ || !this._h) return; const n = new Date(), w = this._s(this._m.weather), p = this._s(this._m.power), lc = this._h.locale?.language || "en";
    const tz = this._h.config?.time_zone;
    this.$.top.innerHTML = `<div><b>${n.toLocaleTimeString(lc, { hour: "numeric", minute: "2-digit", timeZone: tz })}</b><span>${n.toLocaleDateString(lc, { weekday: "long", month: "long", day: "numeric", timeZone: tz })}</span></div>` +
      (w ? `<div><b>${Math.round(w.attributes.temperature)}°</b><span>${esc(w.state.replace(/[-_]/g, " ").replace("partlycloudy", "partly cloudy"))}</span></div>` : "") +
      (p && this._live(this._m.power) ? `<div><b>${(+p.state / (p.attributes.unit_of_measurement === "kW" ? 1 : 1000)).toFixed(1)} kW</b><span>solar now</span></div>` : "");
  }
  _rgb(id) {
    const a = this._s(id)?.attributes || {}; if (a.color_mode && a.color_mode !== "color_temp" && a.rgb_color) return a.rgb_color;
    const k = a.color_temp_kelvin; return k ? (k > 4500 ? [235, 242, 255] : k > 3400 ? [255, 226, 190] : [255, 190, 120]) : [255, 184, 112];
  }
  _sync() {
    if (!this._m || !this._drawn) return; const f = this.V;
    for (const [e, file] of Object.entries(f.layers)) {
      const el = this.$.stage.querySelector(`[data-g="${e}"]`), on = this._on(e); if (!el) continue;
      const b = this._s(e)?.attributes.brightness, key = on ? `${b}|${this._rgb(e)}` : "off"; if (this._drawn[e] === key) continue; this._drawn[e] = key;
      if (on && !this._warm.has(e)) { this._warm.add(e); for (const v of this.F._v) if (v.layers[e]) this._pre(v.layers[e]).catch(() => {}); }   // this light at every angle
      if (on && !el.style.backgroundImage) {
        // the glow's colour multiplies its picture: without the picture it would be a solid sheet of colour, so stay hidden until it's here
        if (this._img[file]) el.style.backgroundImage = `url(${this._img[file]})`;
        else { this._drawn[e] = null; el.style.opacity = 0; this._url(file).then(() => this._sync()).catch(() => {}); continue; }
      }
      if (on) el.style.backgroundColor = `rgb(${this._rgb(e)})`;
      el.style.opacity = on ? (b == null ? 1 : 0.25 + 0.75 * (b / 255)) : 0;
    }
    for (const el of this.$.stage.querySelectorAll("[data-op]")) el.setAttribute("class", !this._live(el.dataset.op) ? "na" : this._open_(el.dataset.op) ? "open" : "closed");
    for (const [k, r] of Object.entries(f.rooms)) {
      const p = this.$.stage.querySelector(`.pill[data-room="${k}"]`); if (!p) continue;
      const on = (r.lights || []).filter((e) => this._on(e)).length, fan = (r.fans || []).some((e) => this._on(e)), bad = [...(r.contacts || []), ...(r.covers || [])].some((e) => this._open_(e)) ? "open" : (r.locks || []).some((e) => this._s(e)?.state === "unlocked") ? "unlocked" : "";
      const t = r.temp && this._live(r.temp) ? `${Math.round(+this._s(r.temp).state)}°` : "", hu = r.humidity && this._live(r.humidity) ? `${Math.round(+this._s(r.humidity).state)}%` : "";
      const alert = (r.info || []).some((e) => this._s(e)?.attributes.device_class === "problem" && this._on(e));
      const sub = [bad ? `<span class="warn">${bad}</span>` : alert ? `<span class="warn">needs attention</span>` : "", t, hu].filter(Boolean).join(" · ");
      const html = `<span class="ic ${on ? "on" : ""} ${alert ? "alert" : ""}"><ha-icon class="${fan ? "spin" : ""}" icon="${esc(fan ? "mdi:fan" : r.icon || "mdi:floor-plan")}"></ha-icon></span>${r.small ? "" : `<span>${esc(r.name)}${sub ? `<small>${sub}</small>` : ""}</span>`}`;
      if (p._h !== html) { p._h = html; p.innerHTML = html; }
    }
    const nOn = this._allLights().filter((e) => this._on(e)).length;
    const nOpen = this._rooms().flatMap((r) => [...(r.contacts || []), ...(r.covers || [])]).filter((e) => this._open_(e)).length;
    const rail = this._m.floors.map((x, i) => `<button data-floor="${i}" class="${i === this._floor ? "sel" : ""}"><ha-icon icon="${esc(x.icon)}"></ha-icon>${esc(x.name)}</button>`).join("") +
      [["lights", "mdi:lightbulb-group", `${nOn} on`], ["climate", "mdi:thermostat", "Climate"], ["doors", nOpen ? "mdi:door-open" : "mdi:lock", nOpen ? `${nOpen} open` : "Doors"],
       ...(this._routines().length ? [["routines", "mdi:play-circle-outline", "Automations"]] : [])].map(([v, i, n]) => `<button data-view="${v}"><ha-icon icon="${i}"></ha-icon>${n}</button>`).join("");
    if (this._railH !== rail) this.$.rail.innerHTML = this._railH = rail;
    if ((this._room || this._view) && !this._drag) this._panel();
  }
  _rooms() { return this._m.floors.flatMap((f) => Object.values(f.rooms)); }
  _routines() { return (this._c.routines || []).map((r) => (typeof r === "string" ? { entity: r } : r)).filter((r) => r?.entity && this._s(r.entity)); }
  _routine(r) {
    const e = r.entity, s = this._s(e), a = s.attributes, run = s.state === "on", live = this._live(e), arm = this._arm === e;
    const last = a.last_triggered ? new Date(a.last_triggered) : null, ago = last ? Math.round((Date.now() - last) / 6e4) : null;
    const when = ago == null ? "" : ago < 1 ? "just now" : ago < 60 ? `${ago} min ago` : last.toDateString() === new Date().toDateString() ? last.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : last.toLocaleDateString([], { month: "short", day: "numeric" });
    const sub = [r.note, run ? "Running…" : when && `Last run ${when}`].filter(Boolean).join(" · ");
    return `<div class="row ${live ? "" : "na"}"><span class="ic ${run ? "on" : ""}"><ha-icon icon="${esc(r.icon || a.icon || "mdi:script-text-play")}"></ha-icon></span><span class="t">${esc(r.name || a.friendly_name || e)}<small>${esc(sub)}</small></span><button class="btn ${arm ? "arm" : ""}" data-run="${esc(e)}" ${live && !run ? "" : "disabled"}>${run ? "Running" : arm ? "Tap again to run" : "Run"}</button></div>`;
  }
  _allLights() { return [...new Set(this._rooms().flatMap((r) => r.lights || []))]; }

  _light(e) {
    const s = this._s(e); if (!s) return ""; const a = s.attributes, on = s.state === "on", live = this._live(e) || s.state === "unknown", m = a.supported_color_modes || [];
    const dim = m.some((x) => x !== "onoff"), col = m.some((x) => ["hs", "xy", "rgb", "rgbw", "rgbww"].includes(x)), pct = on ? this._dimHeld(e, Math.round((a.brightness ?? 255) / 2.55)) : 0;
    return `<div class="row wrap ${live ? "" : "na"}"><span class="ic ${on ? "on" : ""}"><ha-icon icon="mdi:lightbulb"></ha-icon></span><span class="t">${esc(this._name(e))}<small>${!live ? "Offline" : on ? (dim ? pct + "%" : "On") : "Off"}</small></span><button class="btn ${on ? "on" : ""}" data-tog="${esc(e)}" aria-pressed="${on}" ${live ? "" : "disabled"}>${on ? "On" : "Off"}</button>` +
      (dim && live ? `<input type="range" min="1" max="100" value="${pct || 1}" data-dim="${esc(e)}" aria-label="Brightness, ${esc(this._name(e))}">` : "") +
      (col && live ? `<div class="sw">${SWATCH.map(([n, c], i) => `<button style="background:rgb(${c})" data-col="${esc(e)}" data-i="${i}" aria-label="${n}"></button>`).join("")}</div>` : "") + `</div>`;
  }
  _fan(e) {
    const s = this._s(e); if (!s) return ""; const on = s.state === "on", live = this._live(e), a = s.attributes, sp = this._m.fan_speeds?.[e] || (a.percentage_step ? [[33, "Low"], [66, "Med"], [100, "High"]] : null);
    const cur = a.percentage || 0, near = sp && on ? sp.reduce((b, x) => (Math.abs(x[0] - cur) < Math.abs(b[0] - cur) ? x : b))[0] : -1;
    return `<div class="row wrap ${live ? "" : "na"}"><span class="ic ${on ? "on" : ""}"><ha-icon class="${on ? "spin" : ""}" icon="mdi:fan"></ha-icon></span><span class="t">${esc(this._name(e))}<small>${!live ? "Offline" : on ? "Running" : "Off"}</small></span>` +
      (sp ? `<span class="seg"><button class="btn" data-fan="${esc(e)}" data-p="0" ${live && on ? "" : "disabled"}>Off</button>${sp.map(([p, n]) => `<button class="btn ${p === near ? "on" : ""}" data-fan="${esc(e)}" data-p="${p}" ${live ? "" : "disabled"}>${n}</button>`).join("")}</span>`
        : `<button class="btn ${on ? "on" : ""}" data-tog="${esc(e)}" ${live ? "" : "disabled"}>${on ? "On" : "Off"}</button>`) + `</div>`;
  }
  _door(e) {
    const s = this._s(e); if (!s) return ""; const c = e.startsWith("cover."), st = s.state, live = this._live(e), safe = st === (c ? "closed" : "locked"), open = st === (c ? "open" : "unlocked"), arm = this._arm === e;
    const verb = safe ? (c ? "Open" : "Unlock") : c ? "Close" : "Lock";
    return `<div class="row ${live ? "" : "na"}"><span class="ic ${open ? "on" : ""}"><ha-icon icon="${c ? (safe ? "mdi:garage" : "mdi:garage-open") : safe ? "mdi:lock" : "mdi:lock-open-variant"}"></ha-icon></span><span class="t">${esc(this._name(e))}<small class="${open ? "warn" : ""}">${esc(live ? st[0].toUpperCase() + st.slice(1) : "Offline")}</small></span><button class="btn ${open ? "on" : ""} ${arm ? "arm" : ""}" data-door="${esc(e)}" data-verb="${verb}" ${live && (safe || open) ? "" : "disabled"}>${arm ? `Confirm ${verb.toLowerCase()}` : verb}</button></div>`;
  }
  _contact(e) {
    const s = this._s(e); if (!s) return ""; const live = this._live(e), open = this._open_(e), win = s.attributes.device_class === "window";
    return `<div class="row ${live ? "" : "na"}"><span class="ic ${open ? "on" : ""}"><ha-icon icon="mdi:${win ? "window" : "door"}-${live && open ? "open" : "closed"}${win ? "-variant" : ""}"></ha-icon></span><span class="t">${esc(this._name(e))}</span><b class="${open ? "warn" : ""}" style="font-size:15px;font-weight:500">${!live ? "Offline" : open ? "Open" : "Closed"}</b></div>`;
  }
  _climate(e) {
    const s = this._s(e); if (!s) return ""; const a = s.attributes, t = a.temperature, act = a.hvac_action && a.hvac_action !== "idle" ? a.hvac_action : s.state;
    return `<div class="row"><span class="ic ${["heating", "cooling"].includes(a.hvac_action) ? "on" : ""}"><ha-icon icon="mdi:thermostat"></ha-icon></span><span class="t">${esc(this._name(e))}<small>${a.current_temperature ?? "–"}° now · ${esc(String(act).replace("_", " "))}</small></span>${t != null ? `<span class="seg" style="align-items:center"><button class="btn" data-clim="${esc(e)}" data-d="-1" aria-label="Cooler">−</button><b style="font-size:22px;min-width:44px;text-align:center">${this._hold[e] ?? t}°</b><button class="btn" data-clim="${esc(e)}" data-d="1" aria-label="Warmer">+</button></span>` : ""}</div>`;
  }
  _media(e) {
    const s = this._s(e); if (!s) return ""; const a = s.attributes, live = this._live(e) && s.state !== "off", pl = s.state === "playing";
    return `<div class="row wrap ${live ? "" : "na"}"><span class="ic ${pl ? "on" : ""}"><ha-icon icon="mdi:music"></ha-icon></span><span class="t">${esc(this._name(e))}<small>${esc(pl ? [a.media_title, a.media_artist].filter(Boolean).join(" · ") || "Playing" : s.state)}</small></span><button class="btn" data-play="${esc(e)}" ${live ? "" : "disabled"} aria-label="Play or pause"><ha-icon icon="mdi:${pl ? "pause" : "play"}"></ha-icon></button>${live && a.volume_level != null ? `<input type="range" min="0" max="100" value="${Math.round(a.volume_level * 100)}" data-vol="${esc(e)}" aria-label="Volume, ${esc(this._name(e))}">` : ""}</div>`;
  }
  _info(e) {   // read-only: a problem sensor says OK / Needs attention, numbers are rounded, words get a capital
    const s = this._s(e); if (!s) return ""; const a = s.attributes, live = this._live(e), prob = a.device_class === "problem" && s.state === "on", u = a.unit_of_measurement || "";
    const v = !live ? "Offline" : e.startsWith("binary_sensor.") ? (a.device_class === "problem" ? (prob ? "Needs attention" : "OK") : s.state === "on" ? "On" : "Off")
      : s.state !== "" && isFinite(s.state) ? `${Math.round(+s.state)}${u.startsWith("°") ? "°" : u === "%" ? "%" : u ? " " + u : ""}` : s.state.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    return `<div class="row ${live ? "" : "na"}"><span class="ic ${prob ? "alert" : ""}"><ha-icon icon="${esc(a.icon || (prob ? "mdi:alert-circle-outline" : "mdi:information-outline"))}"></ha-icon></span><span class="t">${esc(this._name(e))}</span><b class="${prob ? "warn" : ""}" style="font-size:15px;font-weight:500">${esc(v)}</b></div>`;
  }
  _switch(e) { const s = this._s(e); if (!s) return ""; const on = s.state === "on", live = this._live(e); return `<div class="row ${live ? "" : "na"}"><span class="ic ${on ? "on" : ""}"><ha-icon icon="${esc(s.attributes.icon || "mdi:power")}"></ha-icon></span><span class="t">${esc(this._name(e))}<small>${live ? (on ? "On" : "Off") : "Offline"}</small></span><button class="btn ${on ? "on" : ""}" data-tog="${esc(e)}" ${live ? "" : "disabled"}>${on ? "On" : "Off"}</button></div>`; }
  _panel() {
    const sec = (t, ids, fn, extra = "") => (ids?.length ? `<h3><span>${t}</span>${extra}</h3>${ids.map((e) => fn.call(this, e)).join("")}` : ""); let title, sub = "", body;
    const off = (ids) => (ids?.some((e) => this._on(e)) ? `<button class="btn" data-alloff="${esc(ids.join(","))}">All off</button>` : "");
    if (this._room) {
      const r = this.F.rooms[this._room]; title = r.name;
      sub = [r.temp && this._live(r.temp) && `${Math.round(+this._s(r.temp).state)}°`, r.humidity && this._live(r.humidity) && `${Math.round(+this._s(r.humidity).state)}% humidity`, r.lights?.length && ((n) => `${n} light${n === 1 ? "" : "s"} on`)(r.lights.filter((e) => this._on(e)).length)].filter(Boolean).join(" · ");
      body = sec("Lights", r.lights, this._light, off(r.lights)) + sec("Status", r.info, this._info) + sec("Fans", r.fans, this._fan) + sec("Climate", r.climate, this._climate) + sec("Doors", [...(r.locks || []), ...(r.covers || [])], this._door) + sec("Sensors", r.contacts, this._contact) + sec("Music", r.media, this._media) + sec("More", r.switches, this._switch);
    } else if (this._view === "lights") {
      const on = this._allLights().filter((e) => this._on(e)); title = "Lights on"; sub = `${on.length} on`; body = sec("On now", on, this._light, off(on)) || `<div class="row"><span class="t">All lights are off.</span></div>`;
    } else if (this._view === "climate") { title = "Climate"; body = sec("Thermostats", this._rooms().flatMap((r) => r.climate || []), this._climate) + sec("Fans", this._rooms().flatMap((r) => r.fans || []), this._fan); }
    else if (this._view === "routines") { title = "Automations"; sub = "Tap Run, then tap again to start"; body = this._routines().map((r) => this._routine(r)).join(""); }
    else { title = "Doors"; sub = "Tap twice to lock, unlock, open or close"; body = sec("Locks", this._rooms().flatMap((r) => r.locks || []), this._door) + sec("Garage", this._rooms().flatMap((r) => r.covers || []), this._door) + sec("Door and window sensors", this._rooms().flatMap((r) => r.contacts || []), this._contact); }
    const html = `<header><h2>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}</h2><button class="x" data-close aria-label="Close"><ha-icon icon="mdi:close"></ha-icon></button></header>${body}`;
    if (this._panelH !== html) { const y = this.$.panel.scrollTop; this.$.panel.innerHTML = this._panelH = html; this.$.panel.scrollTop = y; }
    this.$.root.classList.add("open");
  }
  _open(room, view) { this._room = room; this._view = view; this._arm = this._armed = null; this.$.panel.scrollTop = 0; this._panel(); this._fit(); this._bump(); }
  _close() { this._room = this._view = this._arm = this._armed = null; this._drag = false; clearTimeout(this._idle); this.$.root.classList.remove("open"); this._fit(); this._snapBack(); }
  _click(ev) {
    if (Date.now() - (this._turned || 0) < 400) return;   // the click that ends a turn opens nothing
    const t = ev.composedPath().find((n) => n.dataset && Object.keys(n.dataset).length); const d = t?.dataset;
    if (!d) { if (!ev.composedPath().includes(this.$.panel)) this._close(); return; }
    this._bump();
    if (d.room) this._open(d.room); else if ("close" in d) this._close(); else if (d.floor) this._setFloor(+d.floor); else if (d.view) this._open(null, d.view);
    else if (d.tog) this._call(`${d.tog.split(".")[0]}.turn_${this._on(d.tog) ? "off" : "on"}`, { entity_id: d.tog });
    else if (d.alloff) d.alloff.split(",").filter((e) => this._on(e)).forEach((e) => this._call("light.turn_off", { entity_id: e })); // only those on: some are RF toggles
    else if (d.col) this._call("light.turn_on", { entity_id: d.col, rgb_color: SWATCH[d.i][1] });
    else if (d.fan) {
      const p = +d.p;
      if (!p) { if (this._on(d.fan)) this._call("fan.turn_off", { entity_id: d.fan }); } else this._call("fan.set_percentage", { entity_id: d.fan, percentage: p });
    } else if (d.door) {
      const e = d.door, key = e + d.verb;
      if (this._armed !== key) { this._armed = key; this._arm = e; this._panel(); clearTimeout(this._at); this._at = setTimeout(() => { this._arm = this._armed = null; if (this._room || this._view) this._panel(); }, 4000); }
      else { this._arm = this._armed = null; this._call({ Lock: "lock.lock", Unlock: "lock.unlock", Open: "cover.open_cover", Close: "cover.close_cover" }[d.verb], { entity_id: e }); this._panel(); }
    } else if (d.run) {   // routines: first tap arms for 4 s, the second runs the script
      const e = d.run;
      if (this._armed !== "run" + e) { this._armed = "run" + e; this._arm = e; this._panel(); clearTimeout(this._at); this._at = setTimeout(() => { this._arm = this._armed = null; if (this._room || this._view) this._panel(); }, 4000); }
      else { this._arm = this._armed = null; this._call("script.turn_on", { entity_id: e }); this._panel(); }
    } else if (d.clim) {
      const e = d.clim, a = this._s(e).attributes, v = Math.min(a.max_temp ?? 95, Math.max(a.min_temp ?? 45, (this._hold[e] ?? a.temperature) + +d.d)); this._hold[e] = v; this._panel();
      clearTimeout(this._ct); this._ct = setTimeout(() => { this._call("climate.set_temperature", { entity_id: e, temperature: v }); setTimeout(() => { delete this._hold[e]; if (this._room || this._view) this._panel(); }, 4000); }, 900);
    } else if (d.play) this._call("media_player.media_play_pause", { entity_id: d.play });
  }
  _scrolled(g) { return g.dy > 12 && g.dy > g.dx; }
  // A dimmer that ramps (the Inovelli fan lights) reports its new level only once it gets there, ~5 s later. Show the
  // level just set until the light reports one close to it, or for 10 s, so the panel doesn't snap back meanwhile.
  _dimHeld(e, pct) {
    const h = this._dimHold[e]; if (!h) return pct;
    if (Date.now() > h.until || Math.abs(pct - h.pct) <= 3) { delete this._dimHold[e]; return pct; }
    return h.pct;
  }
  _slide(ev, done) {
    const i = ev.target, d = i.dataset; if (!d.dim && !d.vol) return; this._drag = !done; this._dragEl = i; this._bump(); if (!done) return;
    if (this._sl && this._sl.el === i && this._scrolled(this._sl)) { i.value = this._sl.v; return; }   // scrolled, not slid: send nothing
    if (d.dim) { this._dimHold[d.dim] = { pct: +i.value, until: Date.now() + 10000 }; this._call("light.turn_on", { entity_id: d.dim, brightness_pct: +i.value }); } else this._call("media_player.volume_set", { entity_id: d.vol, volume_level: +i.value / 100 });
  }
}
if (!customElements.get("house-map-card")) customElements.define("house-map-card", HouseMapCard);
(window.customCards = window.customCards || []).push({ type: "house-map-card", name: "House map", description: "Touch map of the house" });
