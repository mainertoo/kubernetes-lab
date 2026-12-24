/* wall-whiteboard — the family wall's Draw page (custom:wall-whiteboard-card).
 * Built for the Pi 5 screen: a canvas the size of the screen (not a fixed 3200 px square), a
 * the live stroke drawn on a light overlay canvas and put on the board when the finger lifts (the
 * desynchronized "low-latency" canvas made the pen crawl on the Pi; low_latency: true brings it back),
 * and every touch sample the screen reports (getCoalescedEvents).
 * The board is a list of operations (strokes, text, clear), so undo, redo and zoom stay sharp;
 * it is saved on Home Assistant a moment after each change (whiteboard.py), and "Save" keeps
 * a copy in the history, which can be reopened, downloaded or deleted.
 * Tools: pen, highlighter, eraser, text, pan. Two fingers always pan and zoom. */
(() => {
const API = "/api/wall_whiteboard";
const COLORS = [["#1e293b", "Black"], ["#ef4444", "Red"], ["#f59e0b", "Amber"], ["#10b981", "Green"], ["#3b82f6", "Blue"], ["#8b5cf6", "Purple"], ["#ffffff", "White"]];
const SIZES = [[2, "Fine"], [6, "Medium"], [14, "Broad"], [26, "Extra broad"]];
const TOOLS = [["pen", "mdi:pen", "Pen"], ["marker", "mdi:marker", "Highlighter"], ["eraser", "mdi:eraser", "Eraser"], ["text", "mdi:format-text", "Text"], ["hand", "mdi:hand-back-right-outline", "Pan"]];
const BG = { light: "#ffffff", dark: "#1f2430" };
const MARKER_ALPHA = 0.35, SAVE_AFTER = 1200, MIN_S = 0.25, MAX_S = 6;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const textPx = (w) => 18 + w * 2;
const eraserW = (w) => Math.max(w * 2.5, 16);

const CSS = `
:host{display:block;height:100%}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.wrap{position:relative;height:100vh;min-height:420px;overflow:hidden;font-family:var(--wt-font, system-ui, sans-serif);color:var(--wt-text, #1e293b);user-select:none}
canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block}
canvas.over{pointer-events:none}
.bar{position:absolute;left:0;right:0;margin:0 auto;width:fit-content;top:12px;display:flex;flex-wrap:wrap;justify-content:center;gap:6px;align-items:center;max-width:calc(100% - 24px);
 padding:8px 10px;border-radius:18px;background:var(--wt-solid, #fff);box-shadow:0 6px 22px rgba(0,0,0,.16);z-index:2}
.grp{display:flex;gap:4px;align-items:center;padding:0 6px;border-right:1px solid var(--wt-track, #e5e7eb)}.grp:last-child{border-right:0}
button{all:unset;cursor:pointer;display:grid;place-items:center;min-width:48px;height:48px;border-radius:12px;color:inherit;font:600 14px var(--wt-font, system-ui)}
button:active{transform:scale(.94)}button.on{background:var(--wt-accent, #3b82f6);color:#fff}button[disabled]{opacity:.3;pointer-events:none}
button ha-icon{--mdc-icon-size:26px}
.sw{width:30px;height:30px;border-radius:50%;box-shadow:inset 0 0 0 2px rgba(0,0,0,.18)}
button.on .sw{box-shadow:0 0 0 3px #fff,0 0 0 5px rgba(0,0,0,.35)}
.dot{border-radius:50%;background:currentColor}
.custom{position:relative}.custom input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.zoom{min-width:56px;font-variant-numeric:tabular-nums}
.status{position:absolute;right:16px;bottom:12px;font:500 13px var(--wt-font, system-ui);opacity:.55;z-index:2}
.text-edit{position:absolute;z-index:3;display:flex;flex-direction:column;gap:6px}
.text-edit textarea{min-width:220px;min-height:1.4em;padding:4px 6px;border:2px dashed var(--wt-accent, #3b82f6);border-radius:8px;background:transparent;outline:none;resize:both;font-weight:600;line-height:1.25;font-family:var(--wt-font, system-ui)}
.text-edit .row{display:flex;gap:6px}.text-edit button{min-width:44px;height:44px;background:var(--wt-solid, #fff);box-shadow:0 3px 10px rgba(0,0,0,.2)}
.text-edit .move{cursor:move;touch-action:none}
.modal{position:absolute;inset:0;background:rgba(0,0,0,.35);display:grid;place-items:center;z-index:5}
.box{background:var(--wt-solid, #fff);color:var(--wt-text, #1e293b);border-radius:20px;padding:22px;max-width:min(1100px, 92%);max-height:86%;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.35)}
.box h3{margin:0 0 12px;font-size:22px}.box p{margin:0 0 18px;font-size:17px;opacity:.8}
.box .acts{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}.box .acts button{padding:0 18px;background:var(--wt-track, #e5e7eb)}.box .acts button.main{background:var(--wt-accent, #3b82f6);color:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin-bottom:16px}
.item{border-radius:14px;overflow:hidden;background:var(--wt-track, #eef0f3)}.item img{display:block;width:100%;aspect-ratio:16/10;object-fit:contain;background:#fff}
.item .meta{display:flex;align-items:center;gap:4px;padding:6px 8px}.item .meta span{flex:1;font-size:14px;opacity:.75}
.item button{min-width:42px;height:42px}
.empty{padding:30px;text-align:center;opacity:.6}
`;

class WallWhiteboard extends HTMLElement {
  setConfig(c) { this._c = c || {}; }
  set hass(h) { this._h = h; if (!this._built && this.isConnected) this._build(); }
  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  connectedCallback() {
    if (this._h && !this._built) this._build();
    else if (this._built) { this._fit(); if (!this.dirty) this._load(); }
    this._keyH = (e) => this._key(e); window.addEventListener("keydown", this._keyH);
    this._winH = () => this._fit(); window.addEventListener("resize", this._winH);
  }
  disconnectedCallback() {
    window.removeEventListener("keydown", this._keyH); window.removeEventListener("resize", this._winH);
    this._commitText(); if (this.dirty) this._save();
  }

  /* ---------- setup ---------- */
  _build() {
    this._built = true;
    Object.assign(this, { ops: [], redo: [], dark: false, tool: "pen", color: COLORS[0][0], size: 6, s: 1, tx: 0, ty: 0,
      pointers: new Map(), stroke: null, gesture: null, dirty: false, w: 0, h: 0 });
    const r = this.attachShadow({ mode: "open" });
    r.innerHTML = `<style>${CSS}</style><div class="wrap"><canvas class="main"></canvas><canvas class="over"></canvas>
      <div class="bar"></div><div class="status"></div></div>`;
    this.$wrap = r.querySelector(".wrap"); this.$bar = r.querySelector(".bar"); this.$status = r.querySelector(".status");
    this.$main = r.querySelector("canvas.main"); this.$over = r.querySelector("canvas.over");
    // desynchronized ("low-latency") canvas only on request: on the Pi it made every pen segment slow to appear
    this.ctx = this.$main.getContext("2d", { alpha: false, desynchronized: this._c?.low_latency === true });
    this.octx = this.$over.getContext("2d");
    this.scratch = document.createElement("canvas"); this.sctx = this.scratch.getContext("2d");
    this._bar();
    const c = this.$main;
    c.addEventListener("pointerdown", (e) => this._down(e));
    c.addEventListener("pointermove", (e) => this._move(e));
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) c.addEventListener(t, (e) => this._up(e));
    c.addEventListener("wheel", (e) => this._wheel(e), { passive: false });
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    new ResizeObserver(() => this._resize()).observe(this.$wrap);
    this._fit(); this._load();
  }
  /** Fill the screen below wherever the card starts (the HA bar may be hidden or shown). */
  _fit() {
    const top = Math.max(0, this.getBoundingClientRect().top);
    this.$wrap.style.height = `${Math.max(420, window.innerHeight - top)}px`;
    this._resize();
  }
  _resize() {
    const b = this.$wrap.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!b.width || !b.height) return;
    this.cw = b.width; this.ch = b.height; this.dpr = dpr;
    for (const c of [this.$main, this.$over, this.scratch]) { c.width = Math.round(b.width * dpr); c.height = Math.round(b.height * dpr); }
    if (!this.w) { this.w = Math.round(b.width); this.h = Math.round(b.height); }
    this._redraw();
  }

  /* ---------- toolbar ---------- */
  _bar() {
    const t = TOOLS.map(([id, icon, name]) => `<button data-tool="${id}" title="${name}" aria-label="${name}"><ha-icon icon="${icon}"></ha-icon></button>`).join("");
    const c = COLORS.map(([hex, name]) => `<button data-color="${hex}" title="${name}" aria-label="${name}"><span class="sw" style="background:${hex}"></span></button>`).join("")
      + `<button class="custom" title="Custom colour" aria-label="Custom colour"><ha-icon icon="mdi:palette"></ha-icon><input type="color"></button>`;
    const z = SIZES.map(([w, name]) => `<button data-size="${w}" title="${name}" aria-label="${name}"><span class="dot" style="width:${Math.min(w, 22) + 4}px;height:${Math.min(w, 22) + 4}px"></span></button>`).join("");
    const a = `<button data-act="undo" title="Undo" aria-label="Undo"><ha-icon icon="mdi:undo"></ha-icon></button>
      <button data-act="redo" title="Redo" aria-label="Redo"><ha-icon icon="mdi:redo"></ha-icon></button>`;
    const v = `<button data-act="out" title="Zoom out" aria-label="Zoom out"><ha-icon icon="mdi:magnify-minus-outline"></ha-icon></button>
      <button data-act="fit" class="zoom" title="Reset view" aria-label="Reset view">100%</button>
      <button data-act="in" title="Zoom in" aria-label="Zoom in"><ha-icon icon="mdi:magnify-plus-outline"></ha-icon></button>`;
    const f = `<button data-act="dark" title="Light or dark board" aria-label="Light or dark board"><ha-icon icon="mdi:theme-light-dark"></ha-icon></button>
      <button data-act="clear" title="Clear the board" aria-label="Clear the board"><ha-icon icon="mdi:delete-sweep-outline"></ha-icon></button>
      <button data-act="keep" title="Save to history and start a new board" aria-label="Save to history and start a new board"><ha-icon icon="mdi:content-save-plus-outline"></ha-icon></button>
      <button data-act="history" title="Saved drawings" aria-label="Saved drawings"><ha-icon icon="mdi:history"></ha-icon></button>`;
    this.$bar.innerHTML = [t, c, z, a, v, f].map((g) => `<div class="grp">${g}</div>`).join("");
    this.$bar.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b || b.classList.contains("custom")) return;
      if (b.dataset.tool) { this._commitText(); this.tool = b.dataset.tool; }
      else if (b.dataset.color) { this.color = b.dataset.color; if (this.tool === "eraser" || this.tool === "hand") this.tool = "pen"; }
      else if (b.dataset.size) this.size = +b.dataset.size;
      else this._act(b.dataset.act);
      this._sync();
    });
    const pick = this.$bar.querySelector(".custom input");
    pick.addEventListener("input", () => { this.color = pick.value; if (this.tool === "eraser" || this.tool === "hand") this.tool = "pen"; this._sync(); });
    this._sync();
  }
  _sync() {
    const known = COLORS.some(([hex]) => hex === this.color);
    for (const b of this.$bar.querySelectorAll("button")) {
      const d = b.dataset;
      b.classList.toggle("on", d.tool ? d.tool === this.tool : d.color ? d.color === this.color : d.size ? +d.size === this.size : b.classList.contains("custom") && !known);
    }
    this.$bar.querySelector('[data-act="undo"]').disabled = !this.ops.length;
    this.$bar.querySelector('[data-act="redo"]').disabled = !this.redo.length;
    this.$bar.querySelector('[data-act="fit"]').textContent = `${Math.round(this.s * 100)}%`;
    this.$wrap.style.background = this.dark ? BG.dark : BG.light;
    this.$main.style.cursor = this.tool === "hand" ? "grab" : this.tool === "text" ? "text" : "crosshair";
  }
  _act(a) {
    if (a === "undo") return this._undo();
    if (a === "redo") return this._redo();
    if (a === "in" || a === "out") return this._zoomAt(this.cw / 2, this.ch / 2, a === "in" ? 1.2 : 1 / 1.2);
    if (a === "fit") { this.s = 1; this.tx = 0; this.ty = 0; return this._redraw(); }
    if (a === "dark") {
      this.dark = !this.dark;
      if (this.dark && this.color === COLORS[0][0]) this.color = "#ffffff"; else if (!this.dark && this.color === "#ffffff") this.color = COLORS[0][0];
      this._changed(); return this._redraw();
    }
    if (a === "clear") return this._visible().length && this._ask("Clear the board?", "You can undo this.", [["Clear", "main", () => this._push({ t: "clear" })]]);
    if (a === "keep") return this._keep();
    if (a === "history") return this._history();
  }
  _key(e) {
    if (!this.isConnected || e.target?.tagName === "TEXTAREA" || e.target?.tagName === "INPUT") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? this._redo() : this._undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); this._redo(); }
  }

  /* ---------- operations ---------- */
  _visible() { let i = this.ops.length; while (i-- > 0) if (this.ops[i].t === "clear") break; return this.ops.slice(i + 1); }
  /** Add an operation. Only a clear redraws the board; anything else is drawn on top (a finished pen or
   *  eraser stroke once more in full, to close its last segment). */
  _push(op) {
    this.ops.push(op); this.redo = []; this._changed();
    if (op.t === "clear") return this._redraw();
    const bg = this.dark ? BG.dark : BG.light; this._view(this.ctx); this._render(this.ctx, [op], bg, this.scratch, (c) => this._view(c));
  }
  _undo() { if (!this.ops.length) return; this.redo.push(this.ops.pop()); this._changed(); this._redraw(); }
  _redo() { if (!this.redo.length) return; this.ops.push(this.redo.pop()); this._changed(); this._redraw(); }
  _changed() { this.dirty = true; this._status("Saving…"); clearTimeout(this._st); this._st = setTimeout(() => this._save(), SAVE_AFTER); this._sync(); }

  /* ---------- drawing ---------- */
  _view(ctx) { const k = this.dpr; ctx.setTransform(this.s * k, 0, 0, this.s * k, this.tx * k, this.ty * k); }
  _style(ctx, op, bg) {
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.globalAlpha = 1;
    ctx.strokeStyle = ctx.fillStyle = op.t === "eraser" ? bg : op.c;
    ctx.lineWidth = op.t === "eraser" ? eraserW(op.w) : op.w;
  }
  _path(ctx, p) {
    ctx.beginPath();
    if (p.length <= 2) { ctx.arc(p[0], p[1], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    ctx.lineTo(p[p.length - 2], p[p.length - 1]); ctx.stroke();
  }
  _text(ctx, op) {
    const px = textPx(op.w); ctx.globalAlpha = 1; ctx.fillStyle = op.c; ctx.textBaseline = "top";
    ctx.font = `600 ${px}px ${this._font || "system-ui"}`;
    String(op.s).split("\n").forEach((line, i) => ctx.fillText(line, op.x, op.y + i * px * 1.25));
  }
  /** Draw ops onto ctx (already transformed); marker strokes go through the scratch canvas so they stay even. */
  _render(ctx, ops, bg, scratch, view) {
    for (const op of ops) {
      if (op.t === "text") this._text(ctx, op);
      else if (op.t === "marker") {
        const s = scratch.getContext("2d"); s.setTransform(1, 0, 0, 1, 0, 0); s.clearRect(0, 0, scratch.width, scratch.height);
        view(s); this._style(s, op, bg); this._path(s, op.p);
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = MARKER_ALPHA; ctx.drawImage(scratch, 0, 0); ctx.restore();
      } else if (op.t !== "clear") { this._style(ctx, op, bg); this._path(ctx, op.p); }
    }
  }
  _redraw() {
    if (!this.cw) return;
    cancelAnimationFrame(this._raf); this._raf = 0;
    const ctx = this.ctx, bg = this.dark ? BG.dark : BG.light;
    this._font = getComputedStyle(this.$wrap).fontFamily;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = bg; ctx.fillRect(0, 0, this.$main.width, this.$main.height);
    this._view(ctx); this._render(ctx, this._visible(), bg, this.scratch, (c) => this._view(c));
    this._sync();
  }
  _later() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this._redraw(); }); }
  _pt(e) { const b = this.$main.getBoundingClientRect(); return [(e.clientX - b.left - this.tx) / this.s, (e.clientY - b.top - this.ty) / this.s]; }
  _screen(e) { const b = this.$main.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }

  /* ---------- input ---------- */
  _down(e) {
    this.$main.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, this._screen(e));
    if (this.pointers.size === 2) {                     // second finger: pinch/pan; drop the stroke the first finger began
      if (this.stroke) { this.stroke = null; this._clearOver(); this._redraw(); }
      this._tap = null; this._startGesture(); return;
    }
    if (this.pointers.size > 2 || e.button > 0) return;
    if (this.tool === "hand") { this._startGesture(); return; }
    if (this.tool === "text") { this._tap = { id: e.pointerId, at: this._screen(e), pt: this._pt(e) }; return; }   // opens on lift, so a pinch never does
    const [x, y] = this._pt(e);
    this.stroke = { t: this.tool, c: this.color, w: this.size, p: [r1(x), r1(y)] };
    this._live(true);
  }
  _move(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, this._screen(e));
    if (this.gesture) return this._gestureMove();
    if (!this.stroke) return;
    const evs = e.getCoalescedEvents?.() || [];
    for (const ev of evs.length ? evs : [e]) { const [x, y] = this._pt(ev); const p = this.stroke.p; if (Math.abs(x - p[p.length - 2]) + Math.abs(y - p[p.length - 1]) >= 0.8 / this.s) p.push(r1(x), r1(y)); }
    this._live(false);
  }
  _up(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.gesture) { if (this.pointers.size === 0) { this.gesture = null; this._redraw(); } else this._startGesture(); return; }
    if (this.stroke) { const op = this.stroke; this.stroke = null; this._clearOver(); this._push(op); }
    const t = this._tap; this._tap = null;
    if (t && t.id === e.pointerId && e.type === "pointerup") {
      const [x, y] = this._screen(e);
      if (Math.hypot(x - t.at[0], y - t.at[1]) < 24) { this._commitText(); this._openText(t.pt); }
    }
  }
  /** Draw the stroke on the overlay: the highlighter in full each time (so it stays even), the pen and eraser only
   *  their new segment. _push puts the finished stroke on the board. */
  _live(first) {
    const op = this.stroke, p = op.p, bg = this.dark ? BG.dark : BG.light;
    if (op.t === "marker") {
      const c = this.octx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.$over.width, this.$over.height);
      this._view(c); this._style(c, op, bg); this._path(c, p); this.$over.style.opacity = MARKER_ALPHA; return;
    }
    const c = this.octx; this.$over.style.opacity = 1; c.setTransform(1, 0, 0, 1, 0, 0); this._view(c); this._style(c, op, bg);
    if (first || p.length < 6) { this._path(c, p); this._lastMid = null; return; }
    const n = p.length, from = this._lastMid || [p[n - 6], p[n - 5]];
    const mid = [(p[n - 4] + p[n - 2]) / 2, (p[n - 3] + p[n - 1]) / 2];
    c.beginPath(); c.moveTo(from[0], from[1]); c.quadraticCurveTo(p[n - 4], p[n - 3], mid[0], mid[1]); c.stroke();
    this._lastMid = mid;
  }
  _clearOver() { const c = this.octx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.$over.width, this.$over.height); this._lastMid = null; }
  _startGesture() {
    const pts = [...this.pointers.values()];
    const mid = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
    const d = pts.length > 1 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) : 0;
    this.gesture = { mid, d, s: this.s, bx: (mid[0] - this.tx) / this.s, by: (mid[1] - this.ty) / this.s };
  }
  _gestureMove() {
    const g = this.gesture, pts = [...this.pointers.values()];
    const mid = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
    if (pts.length > 1 && g.d) this.s = clamp(g.s * Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) / g.d, MIN_S, MAX_S);
    this.tx = mid[0] - g.bx * this.s; this.ty = mid[1] - g.by * this.s;
    this._later();
  }
  _wheel(e) {
    e.preventDefault();
    if (e.ctrlKey || !e.shiftKey) { const [x, y] = this._screen(e); this._zoomAt(x, y, Math.exp(-e.deltaY * 0.0015)); }
    else { this.tx -= e.deltaY; this._later(); }
  }
  _zoomAt(x, y, k) {
    const s = clamp(this.s * k, MIN_S, MAX_S), bx = (x - this.tx) / this.s, by = (y - this.ty) / this.s;
    this.s = s; this.tx = x - bx * s; this.ty = y - by * s; this._later();
  }

  /* ---------- text ---------- */
  _openText([x, y]) {
    const box = document.createElement("div"); box.className = "text-edit";
    box.innerHTML = `<div class="row"><button class="move" title="Drag to move" aria-label="Move"><ha-icon icon="mdi:cursor-move"></ha-icon></button>
      <button class="ok" title="Done" aria-label="Done"><ha-icon icon="mdi:check"></ha-icon></button>
      <button class="no" title="Cancel" aria-label="Cancel"><ha-icon icon="mdi:close"></ha-icon></button></div><textarea rows="1" placeholder="Type here"></textarea>`;
    const ta = box.querySelector("textarea"), place = () => {
      box.style.left = `${this.tx + this.edit.x * this.s}px`; box.style.top = `${this.ty + this.edit.y * this.s - 56}px`;
      Object.assign(ta.style, { fontSize: `${textPx(this.size) * this.s}px`, color: this.color });
    };
    this.edit = { x, y, box, place };
    place(); this.$wrap.append(box); setTimeout(() => ta.focus(), 30);
    ta.addEventListener("input", () => { ta.style.height = "auto"; ta.style.height = `${ta.scrollHeight + 4}px`; });
    box.querySelector(".ok").onclick = () => this._commitText();
    box.querySelector(".no").onclick = () => { box.remove(); this.edit = null; };
    const mv = box.querySelector(".move");
    mv.addEventListener("pointerdown", (e) => {
      mv.setPointerCapture(e.pointerId); const start = [e.clientX, e.clientY, this.edit.x, this.edit.y];
      const move = (ev) => { this.edit.x = start[2] + (ev.clientX - start[0]) / this.s; this.edit.y = start[3] + (ev.clientY - start[1]) / this.s; place(); };
      const end = () => { mv.removeEventListener("pointermove", move); mv.removeEventListener("pointerup", end); };
      mv.addEventListener("pointermove", move); mv.addEventListener("pointerup", end);
    });
  }
  _commitText() {
    const ed = this.edit; if (!ed) return; this.edit = null;
    const text = ed.box.querySelector("textarea").value.replace(/\s+$/, ""); ed.box.remove();
    if (text) this._push({ t: "text", c: this.color, w: this.size, x: r1(ed.x), y: r1(ed.y), s: text });
  }

  /* ---------- storage ---------- */
  async _api(path, opts = {}) {
    const r = await this._h.fetchWithAuth(API + path, { ...opts, headers: { "Content-Type": "application/json" } });
    if (!r.ok) throw new Error(`${r.status}`);
    return r.json();
  }
  _status(t) { this.$status.textContent = t; }
  async _load() {
    try {
      const b = await this._api("/board");
      if (this.dirty) return;                             // drawn on while it loaded: keep what is on screen
      if (Array.isArray(b.ops)) Object.assign(this, { ops: b.ops, dark: !!b.dark, w: b.w || this.w, h: b.h || this.h, redo: [] });
      this._status(""); this._redraw();
    } catch (err) { this._status("Not connected: drawings are not being saved"); }
  }
  async _save() {
    clearTimeout(this._st); if (!this.dirty) return;
    this.dirty = false;
    try { await this._api("/board", { method: "PUT", body: JSON.stringify(this._board()) }); this._status(this.dirty ? "Saving…" : "Saved"); }
    catch (err) { this.dirty = true; this._status("Not saved — retrying"); this._st = setTimeout(() => this._save(), 5000); }
  }
  _board(ops = this.ops) { return { w: this.w, h: this.h, dark: this.dark, ops }; }
  /** The drawing as a picture: its content plus a margin, on the board colour. */
  _picture(maxW, ops = this._visible(), dark = this.dark) {
    const bb = bounds(ops, (op) => op.t === "text" ? textPx(op.w) * 0.6 * Math.max(...String(op.s).split("\n").map((l) => l.length)) : 0);
    const m = 40, x0 = bb ? bb[0] - m : 0, y0 = bb ? bb[1] - m : 0, w = bb ? bb[2] - bb[0] + 2 * m : this.w, h = bb ? bb[3] - bb[1] + 2 * m : this.h;
    const k = Math.min(1, maxW / w), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext("2d"), bg = dark ? BG.dark : BG.light, sc = document.createElement("canvas"); sc.width = c.width; sc.height = c.height;
    const view = (ctx) => ctx.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
    x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); view(x); this._render(x, ops, bg, sc, view);
    return c;
  }
  async _keep() {
    if (!this._visible().length) return;
    this._commitText();
    try {
      await this._api("/history", { method: "POST", body: JSON.stringify({ ...this._board(this._visible()), thumb: this._picture(360).toDataURL("image/jpeg", 0.75) }) });
      Object.assign(this, { ops: [], redo: [], s: 1, tx: 0, ty: 0 }); this._changed(); this._redraw(); this._status("Saved to history — new board");
    } catch (err) { this._ask("Could not save", "The drawing is still here. Try again in a moment.", []); }
  }
  async _history() {
    let items = [];
    try { items = await this._api("/history"); } catch (err) { return this._ask("Saved drawings", "Could not load them. Try again in a moment.", []); }
    const fmt = (ts) => new Date(ts * 1000).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const m = this._modal(`<h3>Saved drawings</h3>${items.length ? `<div class="grid">${items.map((it) => `<div class="item" data-id="${esc(it.id)}"><img src="${esc(it.thumb)}" alt="">
      <div class="meta"><span>${esc(fmt(it.ts))}</span><button data-a="open" title="Open" aria-label="Open"><ha-icon icon="mdi:pencil"></ha-icon></button>
      <button data-a="download" title="Download" aria-label="Download"><ha-icon icon="mdi:download"></ha-icon></button>
      <button data-a="delete" title="Delete" aria-label="Delete"><ha-icon icon="mdi:delete-outline"></ha-icon></button></div></div>`).join("")}</div>`
      : `<div class="empty">Nothing saved yet. Use the save button to keep a drawing here.</div>`}<div class="acts"><button class="close">Close</button></div>`);
    m.querySelector(".close").onclick = () => m.remove();
    m.querySelector(".grid")?.addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-a]"); if (!b) return;
      const item = b.closest(".item"), id = item.dataset.id;
      if (b.dataset.a === "delete") return this._ask("Delete this drawing?", "This cannot be undone.", [["Delete", "main", async () => {
        try { await this._api(`/history/${id}`, { method: "DELETE" }); item.remove(); } catch (err) { /* stays listed */ } }]]);
      let full; try { full = await this._api(`/history/${id}`); } catch (err) { return; }
      if (b.dataset.a === "download") return this._download(this._picture(4000, full.ops, full.dark));
      const open = () => { m.remove(); Object.assign(this, { ops: full.ops, redo: [], dark: !!full.dark, s: 1, tx: 0, ty: 0 }); this._changed(); this._redraw(); };
      if (!this._visible().length) return open();
      this._ask("Open this drawing?", "It replaces the board. Save the current board first, or it is lost.", [
        ["Save current, then open", "main", async () => { await this._keep(); open(); }], ["Replace without saving", "", open]]);
    });
  }
  _download(canvas) {
    const a = document.createElement("a"); a.download = `whiteboard-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.png`;
    a.href = canvas.toDataURL("image/png"); a.click();
  }
  _modal(html) {
    const m = document.createElement("div"); m.className = "modal"; m.innerHTML = `<div class="box">${html}</div>`;
    m.addEventListener("click", (e) => { if (e.target === m) m.remove(); });
    this.$wrap.append(m); return m;
  }
  _ask(title, text, actions) {
    const m = this._modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="acts">${actions.map(([l, cls], i) => `<button class="${cls}" data-i="${i}">${esc(l)}</button>`).join("")}<button data-i="x">${actions.length ? "Cancel" : "OK"}</button></div>`);
    m.querySelector(".acts").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; m.remove(); if (b.dataset.i !== "x") actions[+b.dataset.i][2](); });
  }
}

function r1(v) { return Math.round(v * 10) / 10; }
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function bounds(ops, textW) {
  let b = null;
  const add = (x, y, r) => { if (!b) b = [x - r, y - r, x + r, y + r]; else { b[0] = Math.min(b[0], x - r); b[1] = Math.min(b[1], y - r); b[2] = Math.max(b[2], x + r); b[3] = Math.max(b[3], y + r); } };
  for (const op of ops) {
    if (op.t === "text") { add(op.x, op.y, 0); add(op.x + textW(op), op.y + textPx(op.w) * 1.25 * String(op.s).split("\n").length, 0); }
    else if (op.p && op.t !== "eraser") for (let i = 0; i < op.p.length; i += 2) add(op.p[i], op.p[i + 1], op.w);
  }
  return b;
}

if (!customElements.get("wall-whiteboard-card")) customElements.define("wall-whiteboard-card", WallWhiteboard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "wall-whiteboard-card", name: "Wall whiteboard", description: "Drawing board for the family wall" });
})();
