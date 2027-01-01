/* wall-family — the pages behind the Family page's tiles: Day, Shopping, Meals, Sports and Chores.
 * Generic code: calendars, lists and teams come from the dashboard config. Looks come from the
 * theme engine (wall-themes.js), loaded separately. */
await customElements.whenDefined("wall-clock-card");
const Base = Object.getPrototypeOf(customElements.get("wall-clock-card")), { CSS, esc } = Base;
const HOME = "/family-wall", DAY = 864e5;
const go = (p) => { history.pushState(null, "", p); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); };
const param = (k) => new URLSearchParams(location.search).get(k);
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };   // a plain date, local midnight
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fmt = (d, o) => d.toLocaleDateString([], o), clock = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const icon = (i) => `<ha-icon icon="mdi:${i}"></ha-icon>`;

const UI = `${CSS}:host{height:auto}ha-card{padding:18px;border-radius:var(--wt-radius,var(--ha-card-border-radius,12px));box-shadow:var(--wt-shadow,none);border:var(--wt-border-width,0px) solid var(--wt-border-color,transparent)}
#pg{display:flex;flex-direction:column;gap:14px;padding:16px;height:calc(100vh - var(--header-height,56px));min-height:640px}h2{margin:0;font-size:24px;font-weight:var(--wt-weight,700)}
.btn{min-height:50px;min-width:50px;padding:0 18px;border-radius:25px;background:var(--wt-track,rgba(128,128,128,.25));font-size:17px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap}.btn.on,.btn.main{background:var(--wt-button,var(--primary-color));color:var(--wt-button-text,#fff)}.btn.sq{padding:0}.btn.ghost{background:none}.btn.warn{background:#C0392B;color:#fff}
.bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.sp{flex:1}.msg{padding:26px;text-align:center;font-size:18px;color:var(--wt-muted)}.scroll{overflow-y:auto;min-height:0}
input[type=text],input[type=search],input[type=url],input[type=date],input[type=time]{height:54px;padding:0 18px;border:0;border-radius:18px;background:var(--wt-column,var(--secondary-background-color));color:inherit;font:600 18px var(--wt-font,inherit);min-width:0;color-scheme:var(--wall-scheme,light)}input:focus-visible{outline:3px solid var(--wt-accent,var(--primary-color))}
#sheet{position:fixed;inset:0;z-index:8;display:none;place-items:center;background:rgba(0,0,0,.45)}#sheet.open{display:grid}#box{width:min(760px,calc(100% - 40px));max-height:calc(100% - 60px);overflow-y:auto;padding:26px;border-radius:30px;background:var(--wt-solid,var(--card-background-color,#222));box-shadow:0 20px 70px rgba(0,0,0,.45)}#box.wide{width:min(1240px,calc(100% - 40px))}#box header{display:flex;align-items:center;gap:12px;margin-bottom:16px}#box header h2{flex:1;font-size:28px;line-height:1.2}
#toast{position:fixed;bottom:34px;left:50%;transform:translateX(-50%);padding:15px 26px;border-radius:28px;background:var(--wt-button,#222);color:var(--wt-button-text,#fff);font-size:18px;font-weight:700;opacity:0;transition:opacity .3s;pointer-events:none;z-index:9}`;

/* Shared page behaviour: start when shown, stop when hidden, one click handler, a sheet and a toast. */
class Page extends Base {
  set hass(h) { this._h = h; this._show(); if (this._on) this.tick?.(); }
  connectedCallback() { this._show(); }
  disconnectedCallback() { this._on = false; clearInterval(this._iv); this._un?.then((f) => f()).catch(() => {}); this._un = null; this._close(); window.removeEventListener("wall-theme-changed", this._re); this.stop?.(); }
  _show() {
    if (this._on || !this._h || !this._c || !this.isConnected) return;
    this._on = true;
    if (!this._built) {
      this._built = true;
      this.shadowRoot.innerHTML = `<style>${UI}${this.css}</style><div id="pg" class="plain">${this.frame()}</div><div id="sheet" class="plain"><div id="box" role="dialog"></div></div><div id="toast" role="status"></div>`;
      this.shadowRoot.addEventListener("click", (e) => {
        if (e.target.id === "sheet") return this._close();
        const b = e.target.closest("[data-a]"); if (!b || b.disabled) return;
        const f = this["on_" + b.dataset.a]; if (f) f.call(this, b.dataset, b, e);
      });
      this.shadowRoot.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset?.enter) this["on_" + e.target.dataset.enter].call(this, e.target.dataset, e.target, e); if (e.key === "Escape") this._close(); });
      this.wire?.();
    }
    this._re = () => { this._scheme(); this.themed?.(); }; window.addEventListener("wall-theme-changed", this._re); this._scheme();
    this.start();
  }
  _scheme() { const c = (getComputedStyle(this.$("#pg")).color.match(/[\d.]+/g) || [0, 0, 0]).map(Number); this.dark = c[0] + c[1] + c[2] > 380; this.style.setProperty("--wall-scheme", this.dark ? "dark" : "light"); }
  $(q) { return this.shadowRoot.querySelector(q); }
  _sheet(html, wide) { const b = this.$("#box"); b.className = wide ? "wide" : ""; b.innerHTML = html; b.scrollTop = 0; this.$("#sheet").classList.add("open"); }
  _close() { this._sid = null; this.$("#sheet")?.classList.remove("open"); }
  on_close() { this._close(); }
  _toast(t) { const o = this.$("#toast"); o.textContent = t; o.style.opacity = 1; clearTimeout(this._tt); this._tt = setTimeout(() => (o.style.opacity = 0), 3500); }
  _sure(b, label) {                                                       // true on the second tap within 4 s
    if (b._arm) return true;
    const old = b.innerHTML; b._arm = true; b.classList.add("warn"); b.textContent = label;
    setTimeout(() => { b._arm = false; b.classList.remove("warn"); b.innerHTML = old; }, 4000); return false;
  }
  async _do(p, ok) { try { const r = await p; if (ok) this._toast(ok); return r ?? true; } catch (e) { console.warn("wall-family:", e); this._toast(e?.message || e?.body?.message || "That didn't work"); return null; } }
  _ask(domain, service, data) { return this._h.connection.sendMessagePromise({ type: "call_service", domain, service, service_data: data, return_response: true }).then((r) => r.response); }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}
const X = `<button class="btn sq" data-a="close" aria-label="Close">${icon("close")}</button>`;

/* ---------- Day ---------- */
class Day extends Page {
  get css() { return `#strip{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;flex:1}#strip button{height:66px;border-radius:20px;background:var(--wt-column,transparent);font-size:15px;font-weight:700;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15}#strip b{font-size:24px}#strip .td{outline:2px solid var(--wt-accent,var(--primary-color))}#strip .on{background:var(--wt-button,var(--primary-color));color:var(--wt-button-text,#fff)}
#notes{display:flex;gap:10px;flex-wrap:wrap}.chip{display:inline-flex;align-items:center;gap:9px;min-height:44px;padding:0 16px;border-radius:22px;font-size:17px;font-weight:700;background:color-mix(in srgb,var(--c) 24%,var(--wt-solid,transparent));text-align:left}.chip i{width:10px;height:10px;border-radius:50%;background:var(--c)}
#tl{flex:1;padding:0;display:flex;flex-direction:column;min-height:0;overflow:hidden}.row{display:grid;grid-template-columns:70px repeat(var(--n),minmax(0,1fr));gap:8px;padding:0 14px}.who{padding:14px 0 8px;font-size:21px;font-weight:700;display:flex;align-items:center;gap:10px}.who i{width:38px;height:38px;border-radius:var(--wt-icon-radius,50%);display:grid;place-items:center;font:800 18px var(--wt-font,inherit);color:#fff;background:color-mix(in srgb,var(--c) 88%,#000)}.who small{font-size:15px}
.ad{display:flex;flex-direction:column;gap:5px;padding-bottom:8px}.ad button,.ev{background:color-mix(in srgb,var(--c) var(--ti,26%),var(--wt-solid,#222));border-left:6px solid var(--c);text-align:left;border-radius:10px;color:inherit;overflow:hidden}.ad button{padding:8px 11px;font-size:16px;font-weight:700}
#sc{flex:1;overflow-y:auto;min-height:0}#grid{position:relative;height:calc(var(--h)*var(--hrs));margin-bottom:12px}.hr{font-size:14px;color:var(--wt-muted);position:absolute;right:6px;transform:translateY(-50%);white-space:nowrap}.hrs{position:relative}.col{position:relative;border-radius:14px;background:repeating-linear-gradient(to bottom,var(--wt-track,#8884) 0 1px,transparent 1px var(--h)),var(--wt-column,transparent);height:calc(var(--h)*var(--hrs))}
.ev{position:absolute;display:flex;flex-direction:column;justify-content:flex-start;align-items:flex-start;padding:5px 9px;font-size:17px;line-height:1.2;font-weight:700;min-height:30px}.ev small{display:block;font-size:14px}.ev.sm{flex-direction:row;gap:8px;align-items:center;white-space:nowrap}#now{position:absolute;left:0;right:0;height:3px;border-radius:3px;background:#E0483E;pointer-events:none;z-index:2}
.f{display:grid;grid-template-columns:130px 1fr;gap:12px;align-items:center;font-size:18px;font-weight:700}.f .bar input{flex:1}`; }
  frame() { return `<div class="bar"><button class="btn sq" data-a="week" data-n="-7" aria-label="Previous week">${icon("chevron-left")}</button><div id="strip"></div><button class="btn sq" data-a="week" data-n="7" aria-label="Next week">${icon("chevron-right")}</button><button class="btn" data-a="pick">Today</button><button class="btn main" data-a="add">${icon("plus")}Add event</button></div><div id="notes"></div><ha-card id="tl"></ha-card>`; }
  start() { const q = param("d"); this._d = /^\d{4}-\d\d-\d\d$/.test(q || "") ? q : iso(new Date()); this._ev = null; this._scrolled = false; this._load(); this._iv = setInterval(() => { this._load(); }, 60000); }
  themed() { this._draw(); }
  async _load() {
    const d = this._d, a = day(d), b = plus(a, 1), all = [...this._c.people, ...(this._c.notes || [])];
    const r = await Promise.all(all.map((p) => this._h.callApi("GET", `calendars/${p.calendar}?start=${encodeURIComponent(a.toISOString())}&end=${encodeURIComponent(b.toISOString())}`).catch(() => null)));
    if (d !== this._d || !this._on) return;
    this._ev = r.map((l, i) => (l || []).map((e) => {
      const ad = !!e.start.date, s = ad ? day(e.start.date) : new Date(e.start.dateTime), t = ad ? day(e.end.date) : new Date(e.end.dateTime);
      return { ...e, s, t, ad: ad || (s <= a && t >= b), p: all[i] };
    }).filter((e) => e.s < b && (e.t > a || +e.s === +e.t && e.s >= a)));
    this._bad = all.filter((_, i) => !r[i]).map((p) => p.name); this._draw();
  }
  _draw() {
    if (!this._ev) this.$("#tl").innerHTML = `<div class="msg">Loading…</div>`;
    const a = day(this._d), w = plus(a, -a.getDay()), td = iso(new Date());
    this.$("#strip").innerHTML = [...Array(7)].map((_, i) => { const x = plus(w, i), k = iso(x); return `<button data-a="pick" data-d="${k}" class="${k === this._d ? "on" : ""} ${k === td ? "td" : ""}">${fmt(x, { weekday: "short" })}<b>${x.getDate()}</b></button>`; }).join("");
    if (!this._ev) return (this.$("#notes").innerHTML = "");
    const P = this._c.people, flat = this._ev.flat(); this._all = flat; const n = (e) => flat.indexOf(e);
    this.$("#notes").innerHTML = `<h2 style="margin-right:10px;align-self:center">${fmt(a, { weekday: "long", month: "long", day: "numeric" })}</h2>` + this._ev.slice(P.length).flat().map((e) => `<button class="chip" data-a="open" data-n="${n(e)}" style="--c:${esc(e.p.color)}">${e.p.icon ? icon(esc(e.p.icon)) : "<i></i>"}${esc(e.summary)}</button>`).join("") + (this._bad.length ? `<span class="chip" style="--c:#C0392B">Could not load: ${esc(this._bad.join(", "))}</span>` : "");
    const timed = this._ev.slice(0, P.length).map((l) => l.filter((e) => !e.ad).sort((x, y) => x.s - y.s || y.t - x.t)), h = (x) => Math.max(0, Math.min(24, (x - a) / 36e5));
    const all = timed.flat(), h0 = Math.min(7, ...all.map((e) => Math.floor(h(e.s)))), h1 = Math.max(22, ...all.map((e) => Math.ceil(h(e.t)))), hrs = h1 - h0;
    const keep = this.$("#sc")?.scrollTop;
    this.$("#tl").innerHTML = `<div class="row" style="--n:${P.length}"><span></span>${P.map((p, i) => `<div><div class="who" style="--c:${esc(p.color)}"><i>${esc(p.name[0])}</i><span>${esc(p.name)} <small>${this._ev[i].length || ""}</small></span></div><div class="ad">${this._ev[i].filter((e) => e.ad).map((e) => `<button data-a="open" data-n="${n(e)}" style="--c:${esc(p.color)}">${esc(e.summary)}</button>`).join("")}</div></div>`).join("")}</div>
<div id="sc"><div id="grid" class="row" style="--n:${P.length};--hrs:${hrs}"><div class="hrs">${[...Array(hrs - 1)].map((_, i) => `<span class="hr" style="top:calc(var(--h)*${i + 1})">${(h0 + i + 1) % 12 || 12} ${h0 + i + 1 < 12 ? "AM" : "PM"}</span>`).join("")}</div>
${P.map((p, i) => `<div class="col" data-a="slot" data-i="${i}" data-h="${h0}">${this._lanes(timed[i]).map(({ e, l, of }) => { const y = h(e.s) - h0, z = Math.max(h(e.t) - h(e.s), 0.5), sm = z < 0.8; return `<button class="ev ${sm ? "sm" : ""}" data-a="open" data-n="${n(e)}" style="--c:${esc(p.color)};top:calc(var(--h)*${y} + 1px);height:calc(var(--h)*${z} - 3px);left:calc(${(l / of) * 100}% + 3px);width:calc(${100 / of}% - 6px)">${esc(e.summary)}<small>${clock(e.s)}${sm ? "" : " – " + clock(e.t)}${e.location && z >= 1.4 ? "<br>" + esc(e.location) : ""}</small></button>`; }).join("")}</div>`).join("")}${this._d === td && h(new Date()) >= h0 && h(new Date()) <= h1 ? `<div id="now" style="top:calc(var(--h)*${h(new Date()) - h0})"></div>` : ""}</div></div>`;
    const sc = this.$("#sc"), px = Math.max(50, (sc.clientHeight - 14) / hrs); this.$("#tl").style.setProperty("--h", px + "px");
    if (this._scrolled) sc.scrollTop = keep || 0; else { this._scrolled = true; const first = this._d === td ? h(new Date()) - 1 : all.length ? Math.min(...all.map((e) => h(e.s))) - 0.5 : 8; sc.scrollTop = (first - h0) * px; }
  }
  _lanes(l) {                                                             // overlapping events sit side by side
    const out = []; let group = [], end = 0;
    const flush = () => { const of = Math.max(...group.map((g) => g.l)) + 1; group.forEach((g) => out.push({ ...g, of })); group = []; };
    for (const e of l) {
      const t = Math.max(+e.t, +e.s + 18e5); if (group.length && e.s >= end) { flush(); end = 0; }
      let k = 0; while (group.some((g) => g.l === k && g.t > e.s)) k++;
      group.push({ e, l: k, t }); end = Math.max(end, t);
    }
    if (group.length) flush(); return out;
  }
  on_pick({ d }) { this._d = d || iso(new Date()); this._ev = null; this._scrolled = false; history.replaceState(history.state, "", `${location.pathname}?d=${this._d}`); this._draw(); this._load(); }
  on_week({ n }) { this.on_pick({ d: iso(plus(day(this._d), Number(n))) }); }
  on_open({ n }) {
    const e = this._all[n], txt = new DOMParser().parseFromString(e.description || "", "text/html").body.textContent.trim(); this._open = e;
    const last = e.ad ? plus(e.t, -1) : e.t, o = { weekday: "short", month: "short", day: "numeric" }, when = e.start.date ? (iso(last) === iso(e.s) ? "All day" : `${fmt(e.s, o)} – ${fmt(last, o)}`) : `${clock(e.s)} – ${clock(e.t)}`;
    this._sheet(`<header><h2>${esc(e.summary)}</h2>${X}</header><div style="font-size:20px;line-height:1.6"><div class="chip" style="--c:${esc(e.p.color)}"><i></i>${esc(e.p.name)}</div><div style="margin-top:12px">${icon("clock-outline")} ${when}</div>${e.location ? `<div>${icon("map-marker")} ${esc(e.location)}</div>` : ""}${txt ? `<p style="white-space:pre-wrap;font-size:18px">${esc(txt.slice(0, 1500))}</p>` : ""}</div>
${!e.p.readonly && e.uid ? `<div class="bar" style="margin-top:22px"><button class="btn" data-a="del">${icon("delete")}${e.recurrence_id ? "Delete this one" : "Delete"}</button>${e.recurrence_id ? "<small>It repeats. Only this day's event is deleted.</small>" : ""}</div>` : ""}`);
  }
  async on_del(_, b) {
    if (!this._sure(b, "Tap again to delete")) return; const e = this._open;
    if (!(await window.wallPin?.ask("delete an event"))) return;
    if (await this._do(this._h.callWS({ type: "wall_admin/calendar_delete", entity_id: e.p.calendar, uid: e.uid, ...(e.recurrence_id ? { recurrence_id: e.recurrence_id } : {}) }), "Deleted")) { this._close(); this._load(); }
  }
  on_slot({ i, h }, b, ev) { const px = parseFloat(this.$("#tl").style.getPropertyValue("--h")); this._form(Number(i), Number(h) + Math.floor(((ev.clientY - b.getBoundingClientRect().top) / b.getBoundingClientRect().height * b.offsetHeight / px) * 2) / 2); }
  on_add() { this._form(0, this._d === iso(new Date()) ? Math.min(22, new Date().getHours() + 1) : 9); }
  _form(i, h) {
    const t = (x) => `${pad(Math.floor(x))}:${x % 1 ? "30" : "00"}`; this._who = i; this._ad = false;
    this._sheet(`<header><h2>Add event</h2>${X}</header><div class="f"><span>What</span><input type="text" id="fs" data-enter="save" placeholder="Soccer practice"><span>Who</span><div class="bar" id="fw">${this._c.people.map((p, k) => `<button class="btn ${k === i ? "on" : ""}" data-a="who" data-i="${k}">${esc(p.name)}</button>`).join("")}</div>
<span>Day</span><input type="date" id="fd" value="${this._d}"><span>Time</span><div class="bar"><input type="time" id="f0" value="${t(h)}"><span>to</span><input type="time" id="f1" value="${h >= 23 ? "23:59" : t(h + 1)}"><button class="btn" data-a="allday" id="fa">All day</button></div><span>Where</span><input type="text" id="fl" data-enter="save" placeholder="Optional"></div><div class="bar" style="margin-top:22px;justify-content:flex-end"><button class="btn" data-a="close">Cancel</button><button class="btn main" data-a="save">Save</button></div>`);
    this.$("#fs").focus();
  }
  on_who({ i }) { this._who = Number(i); this.shadowRoot.querySelectorAll("#fw .btn").forEach((b, k) => b.classList.toggle("on", k === this._who)); }
  on_allday(_, b) { this._ad = !this._ad; b.classList.toggle("on", this._ad); for (const q of ["#f0", "#f1"]) this.$(q).disabled = this._ad; }
  async on_save() {
    if (this._busy) return; const v = (q) => this.$(q).value.trim(), s = v("#fs"), d = v("#fd"), p = this._c.people[this._who];
    if (!s || !d) return this._toast(s ? "Pick a day" : "Give it a name");
    if (!this._ad && !(v("#f1") > v("#f0"))) return this._toast("The end must be after the start");
    const when = this._ad ? { start_date: d, end_date: iso(plus(day(d), 1)) } : { start_date_time: `${d} ${v("#f0")}:00`, end_date_time: `${d} ${v("#f1")}:00` };
    this._busy = true; const ok = await this._do(this._h.callService("calendar", "create_event", { entity_id: p.calendar, summary: s, ...when, ...(v("#fl") ? { location: v("#fl") } : {}) }), `Added to ${p.name}'s calendar`); this._busy = false;
    if (ok) { this._close(); this.on_pick({ d }); setTimeout(() => this._load(), 4000); }
  }
}

/* ---------- Shopping ---------- */
/* Lists named in the config first, then every other Mealie list, so a list made in Mealie shows up by itself. */
function findLists(h, c) {
  const L = (c.lists || [{ entity: c.entity }]).filter((l) => h.states[l.entity]), E = h.entities || {};
  if (c.discover !== false) for (const id of Object.keys(E)) if (id.startsWith("todo.") && E[id].platform === "mealie" && h.states[id] && !L.some((l) => l.entity === id) && !c.hide?.includes(id)) L.push({ entity: id });
  return L.map((l) => ({ icon: "cart", ...l, name: l.name || E[l.entity]?.name || h.states[l.entity].attributes.friendly_name }));
}
class Shopping extends Page {
  get css() { return `#two{flex:1;display:grid;grid-template-columns:2fr 1fr;gap:16px;min-height:0}#two ha-card{display:flex;flex-direction:column;min-height:0}#new{flex:1;height:64px;font-size:22px;border-radius:32px;padding:0 26px}.bar .btn.big{height:64px;border-radius:32px;font-size:20px;padding:0 28px}
#need{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 14px;align-content:start;grid-auto-rows:max-content;margin-top:12px}#need .msg{grid-column:1/-1}.li{display:flex;align-items:center;gap:4px;min-height:62px;padding:4px 6px;border-radius:18px;background:var(--wt-column,transparent)}.li .nm{flex:1;min-width:0;background:none;text-align:left;font-size:21px;font-weight:700;padding:10px 4px;overflow-wrap:anywhere}.li input{flex:1;font-size:20px}.ck{width:52px;height:52px;flex:none;background:none;display:grid;place-items:center;--mdc-icon-size:32px;color:var(--wt-accent,var(--primary-color))}.li .btn{--mdc-icon-size:22px;color:var(--wt-muted)}.li .btn.warn{color:#fff;padding:0 12px}
#had{display:flex;flex-wrap:wrap;gap:8px;align-content:flex-start;margin-top:12px}#had .btn{font-size:17px;white-space:normal;text-align:left;padding:8px 16px}.li .nm small{display:block;font-size:14px}.to{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0 22px}#top .btn i{font-style:normal;opacity:.75}@media(max-width:1000px){#two{grid-template-columns:1fr}#pg{height:auto}#need{grid-template-columns:1fr}}`; }
  frame() { return `<div class="bar" id="top"></div><div class="bar"><input type="text" id="new" data-enter="put" aria-label="Add items"><button class="btn main big" data-a="put">${icon("plus")}Add</button></div><div id="two"><ha-card><div class="bar"><h2 id="n">To buy</h2></div><div id="need" class="scroll"></div></ha-card><ha-card><div class="bar"><h2 class="sp">Buy again</h2><button class="btn" data-a="clear">Clear</button></div><small>Things you already bought. Tap one to put it back on the list.</small><div id="had" class="scroll"></div></ha-card></div>`; }
  _find() { return findLists(this._h, this._c); }
  tick() { const k = this._find().map((l) => l.entity + l.name).join(); if (k !== this._key2) { this._stopLists(); this._listen(); } }
  start() { this._cur = param("list") || this._cur; this._listen(); }
  stop() { this._stopLists(); }
  _stopLists() { (this._subs || []).forEach((u) => u.then((f) => f()).catch(() => {})); this._subs = []; }
  _listen() {
    this._lists = this._find(); this._key2 = this._lists.map((l) => l.entity + l.name).join(); if (this._cur !== "all" && !this._lists.some((l) => l.entity === this._cur)) this._cur = this._lists[0]?.entity;
    this._subs = this._lists.map((l) => { const u = this._h.connection.subscribeMessage((m) => { l.items = m.items || []; l.bad = false; this._draw(); }, { type: "todo/item/subscribe", entity_id: l.entity }); u.catch(() => { l.bad = true; this._draw(); }); return u; }); this._draw();
  }
  get _shown() { return this._cur === "all" ? this._lists : this._lists.filter((l) => l.entity === this._cur); }
  get _target() { return this._shown[0]; }                                    // in "All", new items go to the first list
  _item(e, u) { return this._lists.find((l) => l.entity === e)?.items?.find((i) => i.uid === u); }
  _draw() {
    const all = this._cur === "all", L = this._shown, left = (l) => (l.items || []).filter((i) => i.status !== "completed"), pick = (f) => L.flatMap((l) => (l.items || []).filter(f).map((i, n) => ({ ...i, l, n })));
    const need = pick((i) => i.status !== "completed"), had = pick((i) => i.status === "completed"), at = (i) => `data-e="${esc(i.l.entity)}" data-u="${esc(i.uid)}"`, tab = (k, n, ic, c) => `<button class="btn ${k === this._cur ? "on" : ""}" aria-pressed="${k === this._cur}" data-a="list" data-e="${esc(k)}">${icon(esc(ic))}${esc(n)}${c ? ` <i>${c}</i>` : ""}</button>`;
    this.$("#top").innerHTML = this._lists.length > 1 ? this._lists.map((l) => tab(l.entity, l.name, l.icon, left(l).length)).join("") + tab("all", "All", "format-list-bulleted", this._lists.reduce((n, l) => n + left(l).length, 0)) : "";
    this.$("#new").placeholder = this._target ? `Add to ${this._target.name}, separated by commas` : "";
    this.$("#n").textContent = need.length ? `To buy (${need.length})` : "To buy";
    this.$("#need").innerHTML = need.map((i) => `<div class="li"><button class="ck" data-a="buy" ${at(i)} aria-label="Bought ${esc(i.summary)}">${icon("checkbox-blank-circle-outline")}</button><button class="nm" data-a="edit" ${at(i)} aria-label="Edit ${esc(i.summary)}">${esc(i.summary)}${all ? `<small>${esc(i.l.name)}</small>` : ""}</button>${!all && i.n ? `<button class="btn sq ghost" data-a="up" data-n="${i.n}" aria-label="Move up">${icon("arrow-up")}</button>` : ""}<button class="btn sq ghost" data-a="del" ${at(i)} aria-label="Remove ${esc(i.summary)}">${icon("delete-outline")}</button></div>`).join("") || `<div class="msg">${!L.length || L.every((l) => l.bad) ? "The shopping list is not available right now." : L.some((l) => !l.items && !l.bad) ? "Loading…" : "Nothing to buy."}</div>`;
    this.$("#had").innerHTML = had.map((i) => `<button class="btn" data-a="again" ${at(i)}>${icon("plus")}${esc(i.summary)}</button>`).join("") || `<div class="msg">Empty</div>`;
  }
  _todo(e, s, d) { return this._do(this._h.callService("todo", s, { entity_id: e, ...d }).then(() => true)); }
  on_list({ e }) { this._cur = e; history.replaceState(history.state, "", `${location.pathname}?list=${encodeURIComponent(e)}`); this._draw(); this.$("#need").scrollTop = 0; }
  async on_put() {
    const i = this.$("#new"), t = this._target, names = i.value.split(",").map((x) => x.trim()).filter(Boolean); if (!names.length || !t?.items) return; i.value = ""; i.focus();
    for (const n of names) { const r = await addItem(this, t.entity, n, t.items); if (r === "there") this._toast(`${n} is already on the list`); if (!r) i.value = i.value ? `${i.value}, ${n}` : n; }
  }
  on_buy({ e, u }, b) { b.innerHTML = icon("check-circle"); this._todo(e, "update_item", { item: u, status: "completed" }); }
  on_again({ e, u }) { this._todo(e, "update_item", { item: u, status: "needs_action" }); }
  on_edit({ e, u }) {
    const i = this._item(e, u), to = this._lists.filter((l) => l.entity !== e && l.items); if (!i) return; this._ed = { e, u };
    this._sheet(`<header><h2>Edit item</h2>${X}</header><div class="bar"><input type="text" id="ed" data-enter="rename" value="${esc(i.summary)}" aria-label="Item" style="flex:1"><button class="btn main" data-a="rename">${icon("check")}Save</button></div>${to.length ? `<h3>Move to</h3><div class="to">${to.map((l) => `<button class="btn" data-a="move" data-t="${esc(l.entity)}">${icon(esc(l.icon))}${esc(l.name)}</button>`).join("")}</div>` : ""}`);
  }
  async on_rename() { const v = this.$("#ed").value.trim(), { e, u } = this._ed; if (!v) return; if (v === this._item(e, u)?.summary || (await this._todo(e, "update_item", { item: u, rename: v }))) this._close(); }
  async on_move({ t }, b) {                                                   // added there first, removed here only once that worked
    const { e, u } = this._ed, i = this._item(e, u), to = this._lists.find((l) => l.entity === t); if (!i || !to?.items) return; b.disabled = true;
    const r = await addItem(this, t, this.$("#ed").value.trim() || i.summary, to.items); if (r && (await this._todo(e, "remove_item", { item: [u] }))) { this._close(); this._toast(`Moved to ${to.name}`); } else b.disabled = false;
  }
  on_up({ n }) { n = Number(n); const l = this._shown[0], N = l.items.filter((i) => i.status !== "completed"); this._do(this._h.callWS({ type: "todo/item/move", entity_id: l.entity, uid: N[n].uid, ...(n > 1 ? { previous_uid: N[n - 2].uid } : {}) })); }
  on_del({ e, u }, b) { if (this._sure(b, "Remove?")) this._todo(e, "remove_item", { item: [u] }); }
  on_clear(_, b) { const L = this._shown.filter((l) => l.items?.some((i) => i.status === "completed")); if (L.length && this._sure(b, "Clear all?")) L.forEach((l) => this._todo(l.entity, "remove_completed_items", {})); }
}
async function addItem(page, entity_id, name, items) {                      // bought before: put it back instead of adding a copy
  const same = items.filter((i) => i.summary.toLowerCase() === name.toLowerCase());
  if (same.some((i) => i.status !== "completed")) return "there";
  const call = same[0] ? ["update_item", { item: same[0].uid, status: "needs_action" }] : ["add_item", { item: name }];
  return page._do(page._h.callService("todo", call[0], { entity_id, ...call[1] }));
}

/* The Family page's list tile: pick a list, add to it, tick things off. Goes back to the first list after 5 quiet minutes. */
class ListTile extends Base {
  set hass(h) { this._h = h; this._sync(); }
  connectedCallback() { this._sync(); }
  disconnectedCallback() { this._drop(); clearTimeout(this._idle); this._k = null; }
  _update() {}
  _drop() { this._un?.then((f) => f()).catch(() => {}); this._un = null; }
  $(q) { return this.shadowRoot.querySelector(q); }
  _sync() {
    if (!this._h || !this._c || !this.isConnected) return;
    const L = findLists(this._h, this._c), k = L.map((l) => l.entity + l.name + this._h.states[l.entity].state).join(); if (k === this._k) return;
    this._k = k; this._lists = L; if (!this._built) this._build(); if (!L.some((l) => l.entity === this._cur)) this._cur = L[0]?.entity; this._tabs(); if (this._on !== this._cur || !this._un) this._listen();
  }
  _build() {
    this._built = true;
    this.shadowRoot.innerHTML = `<style>${CSS}ha-card{padding:14px 16px;display:flex;flex-direction:column;gap:10px}.h{background:none;padding:0;width:100%;text-align:left}.h ha-icon:last-child{margin-left:auto}#tabs{display:flex;gap:7px}#tabs button{flex:1 1 0;min-width:46px;height:48px;border-radius:24px;background:var(--wt-track,rgba(128,128,128,.25));display:flex;align-items:center;justify-content:center;gap:7px;font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;padding:0 8px}#tabs .on{flex:0 1 auto;padding:0 16px;background:var(--wt-button,var(--primary-color));color:var(--wt-button-text,#fff)}#tabs ha-icon{--mdc-icon-size:22px;flex:none}
.add{display:flex;gap:8px}input{flex:1;min-width:0;height:50px;padding:0 18px;border:0;border-radius:25px;background:var(--wt-column,var(--secondary-background-color));color:inherit;font:600 17px var(--wt-font,inherit)}input:focus-visible{outline:3px solid var(--wt-accent,var(--primary-color))}.add button{width:50px;height:50px;flex:none;border-radius:50%;background:var(--wt-button,var(--primary-color));color:var(--wt-button-text,#fff)}
#items{height:${Number(this._c.height) || 180}px;overflow-y:auto}#items button{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:5px 4px;background:none;text-align:left;font-size:18px;font-weight:600;border-top:1px solid var(--wt-track,#8884)}#items button:first-child{border:0}#items ha-icon{flex:none;color:var(--wt-accent,var(--primary-color))}#items p{text-align:center;color:var(--wt-muted);font-weight:600}</style>
<ha-card><button class="h" id="open"><ha-icon icon="mdi:cart"></ha-icon>Shopping lists<ha-icon icon="mdi:chevron-right"></ha-icon></button><div id="tabs"></div><div class="add"><input type="text" id="new"><button id="put" aria-label="Add">${icon("plus")}</button></div><div id="items"></div></ha-card>`;
    this.$("#open").onclick = () => this._c.path && go(`${this._c.path}?list=${encodeURIComponent(this._cur)}`);
    this.$("#tabs").onclick = (e) => { const b = e.target.closest("button"); if (b) this._pick(b.dataset.e); };
    this.$("#put").onclick = () => this._put(); this.$("#new").onkeydown = (e) => { if (e.key === "Enter") this._put(); }; this.$("#new").oninput = () => this._rest();
    this.$("#items").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; b.firstElementChild.setAttribute("icon", "mdi:check-circle"); this._rest(); this._do(this._h.callService("todo", "update_item", { entity_id: this._cur, item: b.dataset.u, status: "completed" })); };
  }
  _pick(e) { this._cur = e; this._tabs(); this._listen(); this._rest(); }
  _rest() { clearTimeout(this._idle); this._idle = setTimeout(() => { if (this._lists?.[0] && this._cur !== this._lists[0].entity) { this.$("#new").value = ""; this._pick(this._lists[0].entity); clearTimeout(this._idle); } }, 300000); }
  _tabs() {
    this.$("#tabs").innerHTML = this._lists.length > 1 ? this._lists.map((l) => { const on = l.entity === this._cur; return `<button class="${on ? "on" : ""}" aria-pressed="${on}" aria-label="${esc(l.name)}" data-e="${esc(l.entity)}">${icon(esc(l.icon))}${on ? `<span>${esc(l.name)}</span>` : ""}${Number(this._h.states[l.entity].state) || ""}</button>`; }).join("") : "";
    const l = this._lists.find((x) => x.entity === this._cur), i = this.$("#new"); i.placeholder = l ? `Add to ${l.name}` : ""; i.setAttribute("aria-label", i.placeholder);
  }
  _say(t) { this.$("#items").innerHTML = `<p>${t}</p>`; }
  _listen() {
    this._drop(); const e = (this._on = this._cur); this._items = null; if (!e) return this._say("No lists."); this._say("Loading…");
    this._un = this._h.connection.subscribeMessage((m) => { if (e === this._cur) { this._items = m.items || []; this._draw(); } }, { type: "todo/item/subscribe", entity_id: e }); this._un.catch(() => { if (e === this._cur) this._say("Not available right now."); });
  }
  _draw() { const N = this._items.filter((i) => i.status !== "completed"); if (!N.length) return this._say("Nothing to buy."); const o = this.$("#items"), y = o.scrollTop; o.innerHTML = N.map((i) => `<button data-u="${esc(i.uid)}" aria-label="Bought ${esc(i.summary)}">${icon("checkbox-blank-circle-outline")}<span>${esc(i.summary)}</span></button>`).join(""); o.scrollTop = y; }
  async _do(p) { try { return (await p) ?? true; } catch (e) { console.warn("wall-list-card:", e); this.dispatchEvent(new CustomEvent("hass-notification", { bubbles: true, composed: true, detail: { message: e?.message || "That didn't work" } })); if (this._items) this._draw(); return null; } }
  async _put() {
    const i = this.$("#new"), e = this._cur, items = this._items, names = i.value.split(",").map((x) => x.trim()).filter(Boolean); if (!names.length || !items) return; i.value = ""; i.focus(); this._rest();
    for (const n of names) if (!(await addItem(this, e, n, items))) i.value = i.value ? `${i.value}, ${n}` : n;
  }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
}

/* ---------- Meals ---------- */
const TYPES = ["dinner", "breakfast", "lunch", "side", "snack", "dessert", "drink"], Cap = (s) => s[0].toUpperCase() + s.slice(1);
const FACTS = [["calories", "Calories", "kcal"], ["protein_content", "Protein", "g"], ["carbohydrate_content", "Carbs", "g"], ["fat_content", "Fat", "g"], ["fiber_content", "Fiber", "g"], ["sugar_content", "Sugar", "g"], ["saturated_fat_content", "Saturated fat", "g"], ["sodium_content", "Sodium", "mg"], ["cholesterol_content", "Cholesterol", "mg"]];
const num = (v) => { const m = String(v ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
class Meals extends Page {
  get css() { return `#week{flex:1;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:12px;min-height:0}.d{padding:14px!important;display:flex;flex-direction:column;gap:9px;overflow-y:auto}.d.td{outline:3px solid var(--wt-accent,var(--primary-color))}.d h2{font-size:20px}.d h2 small{font-size:16px}.lab{font-size:15px;font-weight:700;color:var(--wt-muted);margin-top:4px}
.ml{display:block;width:100%;padding:0;border-radius:16px;background:var(--wt-column,transparent);text-align:left;overflow:hidden;font-size:18px;line-height:1.25;font-weight:700;flex:none}.ml img,.rc img{display:block;width:100%;height:120px;object-fit:cover}.ml span{display:block;padding:11px 13px}.ml small{display:block;font-size:15px}.ml.no{border:2px dashed var(--wt-track,#8886);background:none;color:var(--wt-muted);text-align:center;font-size:16px}.kcal{margin-top:auto;padding-top:8px;font-size:15px;font-weight:700;color:var(--wt-muted)}
#lib,.pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px;align-content:start;padding:4px}#lib{flex:1}.rc{padding:0;border-radius:18px;overflow:hidden;background:var(--wt-column,transparent);text-align:left;font-size:18px;font-weight:700;line-height:1.25;border:0}.rc .ph,.ml .ph{height:120px;display:grid;place-items:center;background:linear-gradient(135deg,#E9A23B,#E07A5F);color:#fff;--mdc-icon-size:44px}.rc span{display:block;padding:11px 13px}.rc small{display:block;font-size:15px}
#rec{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);gap:28px;font-size:18px;line-height:1.45}#rec img{width:100%;max-height:270px;object-fit:cover;border-radius:20px}.nut{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}.nut div{padding:10px 12px;border-radius:14px;background:var(--wt-column,var(--wt-track))}.nut b{display:block;font-size:21px}.nut small{font-size:14px}h3{margin:16px 0 8px;font-size:21px}ul,ol{margin:0;padding-left:24px}li{margin-bottom:8px}@media(max-width:1000px){#week{grid-template-columns:repeat(2,1fr)}#pg{height:auto}#rec{grid-template-columns:1fr}}`; }
  frame() { return `<div class="bar" id="top"></div><div id="week"></div><div id="lib" class="scroll" hidden></div>`; }
  start() { this._w = iso(new Date()); this._tab = "week"; this._full ??= {}; this._top(); this._load(); this._iv = setInterval(() => this._load(), 120000); }
  _m(service, data = {}) { return this._ask("mealie", service, { config_entry_id: this._c.config_entry_id, ...data }); }
  _pic(r) { return r?.image && /^[0-9a-f-]+$/i.test(r.recipe_id) ? `<img src="${esc(this._c.mealie_url)}/api/media/recipes/${r.recipe_id}/images/min-original.webp" alt="" loading="lazy">` : ""; }
  _top() {
    const w = this._tab === "week", a = day(this._w), o = { month: "short", day: "numeric" };
    this.$("#top").innerHTML = `<button class="btn ${w ? "on" : ""}" data-a="tab" data-t="week">${icon("calendar-week")}Meal plan</button><button class="btn ${w ? "" : "on"}" data-a="tab" data-t="lib">${icon("book-open-variant")}Recipes</button><span class="sp"></span>${w ? `<button class="btn sq" data-a="week" data-n="-7" aria-label="Earlier">${icon("chevron-left")}</button><h2>${fmt(a, o)} – ${fmt(plus(a, 6), o)}</h2><button class="btn sq" data-a="week" data-n="7" aria-label="Later">${icon("chevron-right")}</button><button class="btn" data-a="week" data-n="0">This week</button>` : `<input type="search" id="q" placeholder="Search recipes" style="width:340px"><button class="btn" data-a="link">${icon("link-plus")}Add from a web link</button>`}`;
    this.$("#week").hidden = !w; this.$("#week").style.display = w ? "" : "none"; this.$("#lib").hidden = w; this.$("#lib").style.display = w ? "none" : "";
    const q = this.$("#q"); if (q) q.oninput = () => { clearTimeout(this._qt); this._qt = setTimeout(() => this._find(q.value.trim(), "#lib"), 500); };
  }
  on_tab({ t }) { this._tab = t; this._top(); t === "lib" ? this._find("", "#lib") : this._load(); }
  on_week({ n }) { this._w = Number(n) ? iso(plus(day(this._w), Number(n))) : iso(new Date()); this._plan = null; this._top(); this._load(); }
  async _load() {
    const w = this._w; if (!this._plan) this.$("#week").innerHTML = `<div class="msg" style="grid-column:1/-1">Loading…</div>`;
    try {
      const r = await this._m("get_mealplan", { start_date: w, end_date: iso(plus(day(w), 6)) }); if (w !== this._w || !this._on) return;
      this._plan = r.mealplan || []; this._week();
      for (const id of new Set(this._plan.map((p) => p.recipe?.recipe_id).filter(Boolean))) if (!this._full[id]) await this._get(id).catch(() => {});
      if (w === this._w && this._on) this._week();
    } catch (e) { if (!this._plan) this.$("#week").innerHTML = `<div class="msg" style="grid-column:1/-1">Could not reach Mealie: ${esc(e.message || "")}</div>`; }
  }
  async _get(id) { return (this._full[id] = (await this._m("get_recipe", { recipe_id: id })).recipe); }
  _week() {
    const td = iso(new Date()), html = [...Array(7)].map((_, i) => {
      const d = iso(plus(day(this._w), i)), L = this._plan.map((p, n) => ({ ...p, n })).filter((p) => String(p.mealplan_date).slice(0, 10) === d), k = L.map((p) => num(this._full[p.recipe?.recipe_id]?.nutrition?.calories)), has = k.filter((x) => x != null), food = L.filter((p) => p.recipe);
      return `<ha-card class="d ${d === td ? "td" : ""}"><h2>${fmt(day(d), { weekday: "long" })} <small>${day(d).getDate()}</small></h2>${TYPES.map((t) => { const M = L.filter((p) => p.entry_type === t); if (!M.length && !["dinner", "breakfast", "lunch"].includes(t)) return ""; return `<div class="lab">${Cap(t)}</div>${M.map((p) => { const c = num(this._full[p.recipe?.recipe_id]?.nutrition?.calories); return `<button class="ml" data-a="meal" data-n="${p.n}">${t === "dinner" ? this._pic(p.recipe) : ""}<span>${esc(p.recipe?.name || p.title || p.description || "Meal")}${c != null ? `<small>${Math.round(c)} kcal</small>` : ""}</span></button>`; }).join("")}${M.length ? "" : `<button class="ml no" data-a="choose" data-d="${d}" data-t="${t}"><span>${icon("plus")}</span></button>`}`; }).join("")}<button class="btn" style="flex:none;margin-top:4px" data-a="choose" data-d="${d}" data-t="side">${icon("plus")}Add</button>${has.length ? `<div class="kcal">${has.length < food.length ? "At least " : ""}${Math.round(has.reduce((x, y) => x + y)).toLocaleString()} kcal per person</div>` : ""}</ha-card>`;
    }).join("");
    if (html !== this._wk || !this.$("#week .d")) this.$("#week").innerHTML = this._wk = html;
  }
  async _find(q, box) {
    const el = this.$(box), id = (this._fid = {}); el.innerHTML = `<div class="msg" style="grid-column:1/-1">Loading…</div>`;
    try {
      const r = await this._m("get_recipes", { result_limit: 100, ...(q ? { search_terms: q } : {}) }); if (id !== this._fid) return;
      this._found = r.recipes.items; const a = box === "#lib" ? "recipe" : "use";
      el.innerHTML = this._found.map((x) => `<button class="rc" data-a="${a}" data-id="${esc(x.recipe_id)}">${this._pic(x) || `<div class="ph">${icon("silverware-fork-knife")}</div>`}<span>${esc(x.name)}${x.total_time ? `<small>${esc(x.total_time)}</small>` : ""}</span></button>`).join("") || `<div class="msg" style="grid-column:1/-1">${q ? "No recipe matches." : "No recipes in Mealie yet. Add one from a web link."}</div>`;
    } catch (e) { el.innerHTML = `<div class="msg" style="grid-column:1/-1">Could not reach Mealie.</div>`; }
  }
  on_choose({ d, t }) { this._slot = { d, t }; this._chooser(); }
  _chooser() {
    const { d, t } = this._slot;
    this._sheet(`<header><h2>${fmt(day(d), { weekday: "long", month: "short", day: "numeric" })}</h2>${X}</header><div class="bar" style="margin-bottom:14px">${TYPES.map((x) => `<button class="btn ${x === t ? "on" : ""}" data-a="type" data-t="${x}">${Cap(x)}</button>`).join("")}</div><div class="bar" style="margin-bottom:14px"><input type="text" id="note" data-enter="note" class="sp" placeholder="Type a meal, without a recipe"><button class="btn main" data-a="note">Add</button>${["Leftovers", "Eating out", "Takeout"].map((x) => `<button class="btn" data-a="note" data-v="${x}">${x}</button>`).join("")}<button class="btn" data-a="random">${icon("dice-multiple")}Surprise me</button></div><input type="search" id="pq" placeholder="Search recipes" style="width:100%;margin-bottom:12px"><div class="pick" id="pk"></div>`, true);
    const q = this.$("#pq"); q.oninput = () => { clearTimeout(this._qt); this._qt = setTimeout(() => this._find(q.value.trim(), "#pk"), 500); }; this._find("", "#pk");
  }
  on_type({ t }, b) { this._slot.t = t; b.parentNode.querySelectorAll(".btn").forEach((x) => x.classList.toggle("on", x === b)); }
  async _set(service, data, ok) { if (this._busy) return; this._busy = true; const r = await this._do(this._m(service, { date: this._slot.d, entry_type: this._slot.t, ...data }), ok); this._busy = false; if (r) { this._close(); this._load(); } }
  on_use({ id }) { this._set("set_mealplan", { recipe_id: id }, "Planned"); }
  on_note({ v }) { const n = v || this.$("#note").value.trim(); n ? this._set("set_mealplan", { note_title: n }, "Planned") : this._toast("Type a meal first"); }
  on_random() { this._set("set_random_mealplan", {}, "Planned"); }
  on_meal({ n }) { const p = this._plan[n]; this._entry = p; p.recipe ? this._recipe(p.recipe.recipe_id) : this._sheet(`<header><h2>${esc(p.title || p.description || "Meal")}</h2>${X}</header><small style="font-size:18px">${Cap(p.entry_type)}, ${fmt(day(String(p.mealplan_date).slice(0, 10)), { weekday: "long", month: "long", day: "numeric" })}</small>${p.title && p.description ? `<p style="font-size:18px">${esc(p.description)}</p>` : ""}<div class="bar" style="margin-top:20px"><button class="btn" data-a="unplan">${icon("calendar-remove")}Remove from plan</button></div>`); }
  on_recipe({ id }) { this._entry = null; this._recipe(id); }
  async _recipe(id) {
    this._sheet(`<header><h2>Loading…</h2>${X}</header>`, true); const sid = (this._sid = {});
    let r; try { r = this._full[id] || (await this._get(id)); } catch (e) { if (sid === this._sid) { this._close(); this._toast("Could not load the recipe"); } return; }
    if (sid !== this._sid) return; this._r = r;
    const N = r.nutrition || {}, facts = FACTS.filter(([k]) => num(N[k]) != null).map(([k, l, u]) => `<div><b>${esc(/[a-z]/i.test(N[k]) ? N[k] : `${N[k]} ${u}`)}</b><small>${l}</small></div>`).join("");
    const info = [r.recipe_servings ? `${r.recipe_servings} servings` : r.recipe_yield, r.prep_time && `Prep ${r.prep_time}`, r.perform_time && `Cook ${r.perform_time}`, r.total_time && `Total ${r.total_time}`].filter(Boolean).join("  ·  ");
    this._sheet(`<header><h2>${esc(r.name)}</h2>${X}</header><div class="bar" style="margin-bottom:18px"><button class="btn main" data-a="shop">${icon("cart-plus")}Ingredients to shopping list</button><button class="btn" data-a="planit">${icon("calendar-plus")}Plan it</button>${this._entry ? `<button class="btn" data-a="unplan">${icon("calendar-remove")}Remove from plan</button>` : ""}</div>
<div id="rec"><div>${this._pic(r)}${info ? `<p><small style="font-size:17px">${esc(info)}</small></p>` : ""}${facts ? `<h3>Per serving</h3><div class="nut">${facts}</div>` : `<p><small>No calorie or macro information in this recipe. Add it in Mealie to see it here.</small></p>`}<h3>Ingredients</h3><ul>${this._ing(r).map((x) => `<li>${esc(x)}</li>`).join("") || "<li>None listed</li>"}</ul></div><div>${r.description ? `<p style="margin-top:0">${esc(r.description)}</p>` : ""}<h3>Steps</h3><ol>${(r.instructions || []).map((s) => `<li>${s.title ? `<b>${esc(s.title)}</b><br>` : ""}${esc(s.text)}</li>`).join("") || "<li>None listed</li>"}</ol></div></div>`, true); this._sid = sid;
  }
  _ing(r) { return (r.ingredients || []).map((i) => (i.display || i.original_text || i.note || i.food?.name || "").trim()).filter(Boolean); }
  async on_shop(_, b) {
    const L = this._ing(this._r); if (!L.length) return this._toast("No ingredients listed"); b.disabled = true; let n = 0;
    const r = await this._do(this._h.connection.sendMessagePromise({ type: "call_service", domain: "todo", service: "get_items", service_data: { entity_id: this._c.shopping_list, status: ["needs_action", "completed"] }, return_response: true }));
    if (r) { const items = r.response[this._c.shopping_list].items; for (const x of L) { const a = await addItem(this, this._c.shopping_list, x, items); if (!a) break; if (a !== "there") n++; } this._toast(n ? `${n} added to the shopping list` : "Nothing new to add"); }
    b.disabled = false;
  }
  on_planit() { const r = this._r; this._pd = iso(new Date()); this._slot = { d: this._pd, t: "dinner" }; this._sheet(`<header><h2>Plan ${esc(r.name)}</h2>${X}</header><div class="bar" style="margin-bottom:14px">${TYPES.map((x) => `<button class="btn ${x === "dinner" ? "on" : ""}" data-a="type" data-t="${x}">${Cap(x)}</button>`).join("")}</div><div class="bar">${[...Array(7)].map((_, i) => { const d = plus(new Date(), i); return `<button class="btn" data-a="plando" data-d="${iso(d)}">${i ? fmt(d, { weekday: "long" }) : "Today"}</button>`; }).join("")}</div>`); }
  on_plando({ d }) { this._slot.d = d; this._set("set_mealplan", { recipe_id: this._r.recipe_id }, "Planned"); }
  async on_unplan(_, b) { if (this._sure(b, "Tap again to remove") && await this._do(this._h.callService("mealie", "delete_mealplan", { config_entry_id: this._c.config_entry_id, mealplan_id: String(this._entry.mealplan_id) }), "Removed")) { this._close(); this._load(); } }
  on_link() { this._sheet(`<header><h2>Add a recipe from a web link</h2>${X}</header><div class="bar"><input type="url" id="u" class="sp" data-enter="import" placeholder="https://"><button class="btn main" data-a="import">Add</button></div><p><small style="font-size:17px">Mealie reads the recipe from the page, with its photo. Calories and macros come along when the page has them.</small></p>`); this.$("#u").focus(); }
  async on_import(_, b) {
    const u = this.$("#u").value.trim(); if (!/^https?:\/\/\S+$/.test(u)) return this._toast("Paste a full web link"); if (this._busy) return; this._busy = true; this._toast("Reading the recipe…");
    const r = await this._do(this._m("import_recipe", { url: u })); this._busy = false; if (r?.recipe) { this._find("", "#lib"); this._full[r.recipe.recipe_id] = r.recipe; this._entry = null; this._recipe(r.recipe.recipe_id); }
  }
}

/* ---------- Sports ---------- */
const COLS = { tsn: [["GP", "gp"], ["W", "w"], ["OTW", "otw"], ["OTL", "otl"], ["L", "l"], ["PTS", "pts"], ["GF–GA", "gfa"]], hockey: [["GP", "gamesPlayed"], ["W", "wins"], ["L", "losses"], ["OT", "otLosses"], ["PTS", "points"], ["Streak", "streak"]], football: [["W", "wins"], ["L", "losses"], ["T", "ties"], ["PCT", "winPercent"], ["Streak", "streak"]], baseball: [["W", "wins"], ["L", "losses"], ["PCT", "winPercent"], ["GB", "gamesBehind"], ["Streak", "streak"]], basketball: [["W", "wins"], ["L", "losses"], ["PCT", "winPercent"], ["GB", "gamesBehind"], ["Streak", "streak"]], soccer: [["GP", "gamesPlayed"], ["W", "wins"], ["D", "ties"], ["L", "losses"], ["PTS", "points"], ["GD", "pointDifferential"]] };
const API = "https://site.api.espn.com/apis";
class Sports extends Page {
  get css() { return `#two{flex:1;display:grid;grid-template-columns:1fr 1.15fr;gap:16px;min-height:0}#two ha-card{display:flex;flex-direction:column;min-height:0}#gs{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px;align-content:start;margin-top:12px;padding:4px}.g{padding:13px 15px;border-radius:18px;background:var(--wt-column,transparent)}.g.me,tr.me{background:var(--wt-today,var(--secondary-background-color))}.g.me{outline:3px solid var(--wt-accent,var(--primary-color))}.st{display:flex;justify-content:space-between;gap:8px;font-size:15px;font-weight:700;color:var(--wt-muted);margin-bottom:8px}.live{color:#E0483E}
.tm{display:flex;align-items:center;gap:11px;font-size:19px;font-weight:700;min-height:42px}.tm img,td img{width:36px;height:36px;object-fit:contain}.tm span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tm small{font-size:14px;margin-left:6px}.tm b{font-size:25px}.tm.lose{opacity:.6}
#sd{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 22px;align-content:start;margin-top:8px}table{width:100%;border-collapse:collapse;font-size:16px;font-variant-numeric:tabular-nums}th{font-size:14px;color:var(--wt-muted);text-align:right;padding:4px 5px}th:first-child{text-align:left;font-size:17px;color:inherit}td{padding:3px 5px;text-align:right;border-top:1px solid var(--wt-track,#8884)}td:first-child{text-align:left;font-weight:700}td div{display:flex;align-items:center;gap:8px}td img{width:26px;height:26px}td:nth-last-child(2){font-weight:700}.sec+.sec{margin-top:10px}#sd table{table-layout:fixed}#sd th+th{width:36px}#sd th:nth-last-child(2){width:44px}#sd th:last-child{width:54px}#sd .few th+th{width:48px}#sd .few th:last-child{width:58px}#sd td div{min-width:0;white-space:nowrap;overflow:hidden}.rk{width:22px;flex:none;text-align:right;color:var(--wt-muted)}tr.cut td{border-top:3px dashed var(--wt-accent,var(--primary-color))}#sh .btn{min-height:44px;font-size:16px;padding:0 14px}#sh h2{margin-right:6px}.ch{font-size:20px;font-weight:700;margin:2px 5px 4px}
.bk{grid-column:1/-1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:auto;gap:10px 16px;align-items:center}.bk .ch{align-self:end}
.bm{padding:9px 11px;border-radius:14px;background:var(--wt-column,transparent)}.bm.me{outline:3px solid var(--wt-accent,var(--primary-color))}.bm .st{margin-bottom:4px;font-size:13px}.bm .tm{font-size:16px;min-height:32px;gap:8px}.bm .tm img{width:30px;height:20px}.bm .tm b{font-size:19px}.bm .tm i{font-style:normal;font-size:13px;color:var(--wt-muted);min-width:22px}.bm.proj .tm span{opacity:.75}.zn{grid-column:1/-1;font-size:15px;color:var(--wt-muted);margin:0 5px}.bk .note{grid-column:1/-1;font-size:15px;color:var(--wt-muted);margin:0 5px}.bk .rel{grid-column:1/-1;max-width:360px}
@media(max-width:1000px){#two{grid-template-columns:1fr}#pg{height:auto}#sd{grid-template-columns:1fr}}`; }
  frame() { return `<div class="bar" id="top"></div><div id="two"><ha-card><h2 id="gt">Scores</h2><div id="gs" class="scroll"></div></ha-card><ha-card><div class="bar" id="sh"></div><div id="sd" class="scroll"></div></ha-card></div>`; }
  start() { const q = (param("league") || "").toUpperCase(); this._l = this._c.leagues.find((l) => l.name === q) || this._l || this._c.leagues[0]; this._reset(); this._iv = setInterval(() => { if (this._any || ++this._n % 10 === 0) this._scores(); }, 30000); }
  _reset() { this._n = 0; this._got = {}; this._any = false; this._ev = this._tb = null; this._d = this._now(); this._load(); }
  _now() { return iso(new Date(Date.now() - 5 * 36e5)); }                    // until 5 AM, "today" is still last night's games
  themed() { this._draw(); }
  _load() { this._draw(); this._scores(); this._stand(); }
  _range() { const d = day(this._d); if ((this._l.path || "").startsWith("football")) { const a = plus(d, -((d.getDay() + 3) % 7)); return [a, plus(a, 6)]; } return [d, d]; }    // a football week runs Thursday to Wednesday
  async _json(u) { const r = await fetch(u, { referrerPolicy: "no-referrer", credentials: "omit" }); if (!r.ok) throw new Error(r.status); return r.json(); }
  get _sport() { return this._l.sport || this._l.path.split("/")[0]; }
  async _scores() {
    if (this._l.source === "tsn") return this._tsn();
    const k = this._l.name + this._d, [a, b] = this._range(), days = [], got = (this._got ??= {}), now = [this._now(), iso(new Date())];
    for (let d = a; d <= b; d = plus(d, 1)) days.push(iso(d));                // ESPN takes one day at a time; other days are asked for once
    const ok = await Promise.all(days.map(async (d) => { const id = this._l.path + d; if (got[id] && !now.includes(d)) return true; try { got[id] = (await this._json(`${API}/site/v2/sports/${id.slice(0, -10)}/scoreboard?limit=100&dates=${d.replace(/-/g, "")}`)).events || []; return true; } catch (e) { return false; } }));
    if (k !== this._l.name + this._d || !this._on) return;
    const all = days.flatMap((d) => got[this._l.path + d] || []); this._bad = ok.includes(false);
    if (!this._bad || all.length) this._ev = [...new Map(all.map((e) => [e.id, e])).values()];
    this._any = (this._ev || []).some((e) => e.status.type.state === "in"); this._draw();
  }
  async _stand() {
    if (this._l.source === "tsn") return;                                    // built from the same games in _tsn()
    const l = this._l; try {
      const r = await this._json(`${API}/v2/sports/${l.path}/standings?level=3`); if (l !== this._l) return; const out = []; let season = "";
      (function walk(n, conf) { const e = n.standings?.entries; if (e?.length) { season = n.standings.seasonDisplayName || season; out.push({ conf, name: n.name, rows: e.map((x) => ({ t: x.team, z: x.note?.description || "", s: Object.fromEntries(x.stats.map((s) => [s.name, s])) })) }); } (n.children || []).forEach((c) => walk(c, n.name)); })(r);
      this._tb = out; this._season = season;
    } catch (e) { if (l !== this._l) return; this._tb = this._tb || []; } this._draw();
  }
  /* Leagues ESPN lacks (World Juniors): TSN's games through wall_sports/tsn (sports.py). Games are reshaped like ESPN's
   * events so the score cards stay the same; group tables are counted from the round-robin results (3 for a win,
   * 2 for an overtime or shootout win, 1 for an overtime or shootout loss), TSN's own group rank breaking ties. */
  async _tsn() {
    const l = this._l, k = l.name + this._d; let r;
    try { r = await this._h.connection.sendMessagePromise({ type: "wall_sports/tsn", league: l.league }); } catch (e) { r = null; }
    if (k !== l.name + this._d || !this._on) return;
    this._bad = !r; if (!r) { this._tb = this._tb || []; return this._draw(); }
    const E = (this._all = r.events), on = (g) => iso(new Date(g.time + "Z"));
    this._ev = E.filter((g) => on(g) === this._d).map((g) => this._espn(g)); this._any = this._ev.some((e) => e.status.type.state === "in");
    this._tb = this._table(E); this._season = l.title || ""; this._draw();
  }
  _flag(t) { return t?.seoIdentifier ? `https://bellmedia-images.stats.bellmedia.ca/resize/images/sports/flags/country-flags/${encodeURIComponent(t.seoIdentifier)}.webp?height=40` : ""; }
  _state(g) { return g.status === "Pre-Game" ? "pre" : /^Final/.test(g.status || "") ? "post" : "in"; }
  _round(g) { return { "Quarter-Final Round": "Quarter-final", "Semi-Final Round": "Semi-final", "Bronze Medal Game": "Bronze", "Gold Medal Game": "Gold", "Relegation Round": "Relegation" }[g.round] || ""; }
  _espn(g) {
    const s = this._state(g), pre = /^Preliminary/.test(g.round || ""), tm = (t, ha) => ({ homeAway: ha, score: t.score ?? "", team: { abbreviation: t.shortName, shortDisplayName: t.shortName === "TBD" ? "TBD" : t.name, logo: this._flag(t) }, records: pre && t.points != null ? [{ summary: `${t.points} pts` }] : [] });
    return { id: g.id, date: g.time + "Z", status: { type: { state: s, name: s === "pre" ? "STATUS_SCHEDULED" : "", shortDetail: g.clock || g.status } }, competitions: [{ competitors: [tm(g.top, "away"), tm(g.bottom, "home")], broadcasts: [{ names: [this._round(g), g.tv].filter(Boolean) }] }] };
  }
  _table(E) {
    const T = {}, up = {}, par = {}, f = (x) => (par[x] === x ? x : (par[x] = f(par[x])));
    const team = (t) => { const k = t.shortName; par[k] ??= k; return (T[k] ??= { t, gp: 0, w: 0, otw: 0, otl: 0, l: 0, gf: 0, ga: 0, pts: 0, seed: 99 }); };
    for (const g of E.filter((g) => /^Preliminary/.test(g.round || "") && g.top.shortName !== "TBD" && g.bottom.shortName !== "TBD")) {
      const a = team(g.top), b = team(g.bottom); par[f(a.t.shortName)] = f(b.t.shortName);
      for (const [x, t] of [[a, g.top], [b, g.bottom]]) if ((g.updated || "") >= (up[t.shortName] || "")) { up[t.shortName] = g.updated || ""; x.t = t; x.seed = t.seed || 99; }
      if (this._state(g) !== "post") continue;
      const ot = /OT|SO/.test(g.clock || ""), [w, lo] = Number(g.top.score) > Number(g.bottom.score) ? [a, b] : [b, a];
      for (const [x, gf, ga] of [[a, g.top.score, g.bottom.score], [b, g.bottom.score, g.top.score]]) { x.gp++; x.gf += Number(gf) || 0; x.ga += Number(ga) || 0; }
      if (ot) { w.otw++; w.pts += 2; lo.otl++; lo.pts++; } else { w.w++; w.pts += 3; lo.l++; }
    }
    const comp = {}; for (const k in T) (comp[f(k)] ??= []).push(T[k]);
    const cfg = this._l.groups || {}, letters = Object.keys(cfg), used = new Set();
    const out = Object.values(comp).map((rows) => { const L = letters.find((x) => rows.some((r) => r.t.shortName === cfg[x])); if (L) used.add(L); return { L, rows }; });
    const free = "ABCDEFGH".split("").filter((x) => !used.has(x)); out.filter((g) => !g.L).sort((x, y) => x.rows[0].t.shortName.localeCompare(y.rows[0].t.shortName)).forEach((g) => (g.L = free.shift()));
    const v = (n) => ({ value: n, displayValue: String(n) });
    return out.sort((x, y) => x.L.localeCompare(y.L)).map(({ L, rows }) => ({ conf: "", L, name: `Group ${L}`, rows: rows.sort((x, y) => y.pts - x.pts || x.seed - y.seed || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf)
      .map((x) => ({ t: { abbreviation: x.t.shortName, shortDisplayName: x.t.name, logos: [{ href: this._flag(x.t) }] }, s: { gp: v(x.gp), w: v(x.w), otw: v(x.otw), otl: v(x.otl), l: v(x.l), pts: v(x.pts), gfa: v(`${x.gf}–${x.ga}`) } })) }));
  }
  /* Bracket: real play-off games once TSN has the teams; until then "if the groups ended now" (A1–B4, A2–B3, A3–B2, A4–B1;
   * the semi-finals are re-seeded, so they wait for the quarter-finals). */
  _bracket() {
    const E = this._all || [], P = (r) => E.filter((g) => g.round === r), G = this._tb || [], seat = (L, n) => { const g = G.find((x) => x.L === L), r = g?.rows[n - 1]; return r ? { tag: L + n, n: r.t.shortDisplayName, a: r.t.abbreviation, f: r.t.logos[0].href } : { tag: L + n, n: "—" }; };
    const tbd = (g) => g.top.shortName === "TBD" && g.bottom.shortName === "TBD", [A, B] = [G[0]?.L || "A", G[1]?.L || "B"], d = (g) => new Date(g.time + "Z");
    const row = (x, sc, won, s) => `<div class="tm ${s === "post" && !won ? "lose" : ""}">${x.tag ? `<i>${esc(x.tag)}</i>` : ""}${x.f ? `<img src="${esc(x.f)}" alt="" loading="lazy">` : ""}<span>${esc(x.n)}</span>${sc == null || sc === "" ? "" : `<b>${esc(sc)}</b>`}</div>`;
    const game = (g, proj, label = "") => {
      if (proj) return `<div class="bm proj ${proj.some((x) => this._me(x.a)) ? "me" : ""}"><div class="st"><span>${esc(proj[0].tag)} v ${esc(proj[1].tag)}</span></div>${proj.map((x) => row(x)).join("")}</div>`;
      const s = this._state(g), t = (x) => (x.shortName === "TBD" ? { n: "TBD" } : { n: x.name, a: x.shortName, f: this._flag(x) }), top = t(g.top), bot = t(g.bottom);
      const when = s === "pre" ? `${fmt(d(g), { weekday: "short", month: "short", day: "numeric" })} ${clock(d(g))}` : `${s === "in" ? "● " : ""}${g.clock || g.status}`;
      return `<div class="bm ${[top, bot].some((x) => this._me(x.a)) ? "me" : ""}"><div class="st"><span class="${s === "in" ? "live" : ""}">${label ? `${label} · ` : ""}${esc(when)}</span><span>${esc(g.tv || "")}</span></div>${row(top, s === "pre" ? null : g.top.score, g.top.hasWon, s)}${row(bot, s === "pre" ? null : g.bottom.score, g.bottom.hasWon, s)}</div>`;
    };
    const qf = P("Quarter-Final Round"), sf = P("Semi-Final Round"), proj = qf.length && qf.every(tbd);
    const pairs = [[seat(A, 1), seat(B, 4)], [seat(B, 2), seat(A, 3)], [seat(B, 1), seat(A, 4)], [seat(A, 2), seat(B, 3)]];
    const at = (c, r, n, html) => html.replace(/^<div class="bm/, `<div style="grid-column:${c};grid-row:${r} / span ${n}" class="bm`), rel = P("Relegation Round")[0];
    const Q = proj ? pairs.map((p) => game(null, p)) : qf.map((g) => game(g)), S = sf.map((g) => game(g)), M = [...P("Gold Medal Game").map((g) => game(g, null, "🥇 Gold")), ...P("Bronze Medal Game").map((g) => game(g, null, "🥉 Bronze"))];
    return `<div class="bk">${proj ? `<div class="note">If the groups ended now. The real games fill in after the round robin.</div>` : ""}<div class="ch" style="grid-row:2">Quarter-finals</div><div class="ch" style="grid-row:2">Semi-finals</div><div class="ch" style="grid-row:2">Medal games</div>${Q.map((h, i) => at(1, 3 + 2 * i, 2, h)).join("")}${S.map((h, i) => at(2, 3 + 4 * i, 4, h)).join("")}${M.map((h, i) => at(3, 3 + 4 * i, 4, h)).join("")}${rel ? `<div class="rel" style="grid-row:12"><div class="ch">Relegation</div>${tbd(rel) ? game(null, [seat(A, 5), seat(B, 5)]) : game(rel)}</div>` : ""}</div>`;
  }
  /* [heading, [sections]] per column block. ESPN's seed already holds each league's tie-breakers and puts division winners first. */
  _groups(view) {
    if (this._l.source === "tsn") return (this._tb || []).map((g) => ["", [{ name: g.name, rank: 1, cut: this._l.advance || 4, rows: g.rows }]]);
    const T = this._tb || [], sport = this._l.path.split("/")[0], v = (r, k) => r.s[k]?.value ?? 0, main = sport === "hockey" ? "points" : "winPercent";
    const seed = (x, y) => (v(x, "playoffSeed") || 99) - (v(y, "playoffSeed") || 99), best = (x, y) => v(y, main) - v(x, main) || (sport === "hockey" ? v(x, "gamesPlayed") - v(y, "gamesPlayed") || v(y, "regWins") - v(x, "regWins") || v(y, "regWins") + v(y, "overtimeWins") - v(x, "regWins") - v(x, "overtimeWins") || v(y, "wins") - v(x, "wins") || v(y, "pointDifferential") - v(x, "pointDifferential") : 0) || seed(x, y);
    const short = (n) => n.replace(/ (Division|Conference)$/, "").replace("American League", "AL").replace("National League", "NL").replace(/^(American|National) Football$/, (_, a) => `${a[0]}FC`), all = (c) => T.filter((g) => !c || g.conf === c).flatMap((g) => g.rows), confs = [...new Set(T.map((g) => g.conf))];
    if (sport === "soccer") {                                                 // one league table in two columns; a dashed line where a zone (Champions League, relegation, ...) starts
      const R = all().sort((x, y) => v(x, "rank") - v(y, "rank")), h = Math.ceil(R.length / 2), at = R.map((r, i) => (i && r.z !== R[i - 1].z ? i : -1)).filter((i) => i > 0);
      return R.length ? [["", [{ name: this._l.name, rank: 1, cut: at.filter((i) => i < h), rows: R.slice(0, h) }]], ["", [{ name: "", rank: h + 1, cut: at.filter((i) => i > h).map((i) => i - h), rows: R.slice(h) }]]] : [];
    }
    if (view === "division") return T.map((g) => ["", [{ name: short(g.name), rows: [...g.rows].sort((x, y) => v(y, main) - v(x, main) || seed(x, y)) }]]);
    if (view === "conference") return confs.map((c) => ["", [{ name: short(c), rank: 1, rows: all(c).sort((x, y) => v(y, main) - v(x, main) || seed(x, y)) }]]);
    if (view === "overall") { const R = all().sort(best), h = Math.ceil(R.length / 2); return R.length ? [["", [{ name: this._l.name, rank: 1, rows: R.slice(0, h) }]], ["", [{ name: "", rank: h + 1, top: R[0], rows: R.slice(h) }]]] : []; }
    if (sport === "basketball") return confs.map((c) => ["", [{ name: short(c), rank: 1, cut: [6, 10], rows: all(c).sort(seed) }]]);   // 1–6 in the playoffs, 7–10 in the play-in
    const [top, wild] = sport === "hockey" ? [3, 2] : [1, 3];                 // places per division, then wild cards per conference
    return confs.map((c) => {
      const D = T.filter((g) => g.conf === c).map((g) => ({ name: short(g.name), rows: [...g.rows].sort(seed) })), rest = D.flatMap((g) => g.rows.slice(top)).sort(seed);
      const lead = top > 1 ? D.map((g) => ({ name: g.name, rank: 1, rows: g.rows.slice(0, top) })) : [{ name: "Division leaders", rank: 1, rows: D.flatMap((g) => g.rows.slice(0, 1)).sort(seed) }];
      return [short(c), [...lead, { name: "Wild card", rank: 1, cut: wild, rows: rest }]];
    });
  }
  get _view() { return (this._views ??= {})[this._l.name] || this._l.standings || (this._l.source === "tsn" ? "groups" : "division"); }
  on_view({ v }) { this._views[this._l.name] = v; this._draw(); this.$("#sd").scrollTop = 0; }
  _logo(u) { return u && /^https:\/\/(a\.espncdn\.com|bellmedia-images\.stats\.bellmedia\.ca)\//.test(u) ? `<img src="${esc(this.dark ? u.replace("/500/", "/500-dark/") : u)}" alt="" loading="lazy">` : ""; }
  _me(a) { return (this._l.teams || []).includes(a); }
  _draw() {
    const [a, b] = this._range(), o = { weekday: "short", month: "short", day: "numeric" }, sport = this._sport, tsn = this._l.source === "tsn", same = iso(a) <= this._now() && this._now() <= iso(b);
    this.$("#top").innerHTML = `${this._c.leagues.map((l, i) => `<button class="btn ${l === this._l ? "on" : ""}" data-a="lg" data-i="${i}">${icon(esc(l.icon || "trophy"))}${esc(l.name)}</button>`).join("")}<span class="sp"></span><button class="btn sq" data-a="move" data-n="-1" aria-label="Earlier">${icon("chevron-left")}</button><h2>${+a === +b ? (this._d === iso(new Date()) ? "Today, " : "") + fmt(a, o) : `${fmt(a, o)} – ${fmt(b, o)}`}</h2><button class="btn sq" data-a="move" data-n="1" aria-label="Later">${icon("chevron-right")}</button>${same ? "" : `<button class="btn" data-a="move" data-n="0">Today</button>`}<button class="btn" data-a="tv">${icon("television-play")}TV guide</button>`;
    this.$("#gt").textContent = +a === +b ? "Scores" : "Scores this week";
    const G = (this._ev || []).map((e) => { const c = e.competitions[0], T = [...c.competitors].sort((x) => (x.homeAway === "away" ? -1 : 1)); return { e, c, T, me: T.some((t) => this._me(t.team.abbreviation)), s: e.status.type.state }; });
    const rank = { in: 0, pre: 1, post: 2 }; G.sort((x, y) => y.me - x.me || (+a === +b || rank[x.s] === 0 || rank[y.s] === 0 ? rank[x.s] - rank[y.s] : 0) || new Date(x.e.date) - new Date(y.e.date));
    this.$("#gs").innerHTML = G.map(({ e, c, T, me, s }) => { const tv = [...new Set((c.broadcasts || []).flatMap((x) => x.names))].slice(0, 2).join(", "), d = new Date(e.date), top = Math.max(...T.map((t) => Number(t.score) || 0)); return `<div class="g ${me ? "me" : ""}"><div class="st"><span class="${s === "in" ? "live" : ""}">${s === "pre" ? `${+a === +b ? "" : fmt(d, { weekday: "short" }) + " "}${e.status.type.name === "STATUS_SCHEDULED" ? clock(d) : esc(e.status.type.shortDetail)}` : `${s === "in" ? "● " : ""}${esc(e.status.type.shortDetail)}`}</span><span>${s === "post" ? "" : esc(tv)}</span></div>${T.map((t) => `<div class="tm ${s === "post" && (Number(t.score) || 0) < top ? "lose" : ""}">${this._logo(t.team.logo)}<span>${esc(t.team.shortDisplayName || t.team.displayName)}<small>${esc(t.records?.[0]?.summary || "")}</small></span>${s === "pre" ? "" : `<b>${esc(t.score)}</b>`}</div>`).join("")}</div>`; }).join("") || `<div class="msg" style="grid-column:1/-1">${this._bad ? "Scores are not available right now." : this._ev ? "No games." : "Loading…"}</div>`;
    this.$("#sh").innerHTML = `<h2>Standings</h2>${(tsn ? [["groups", "Groups"], ["bracket", "Bracket"]] : sport === "soccer" ? [["table", "Table"]] : [["wild", sport === "basketball" ? "Play-in" : "Wild card"], ["division", "Division"], ["conference", sport === "baseball" ? "League" : "Conference"], ["overall", "Overall"]]).map(([k, n]) => `<button class="btn ${k === this._view ? "on" : ""}" aria-pressed="${k === this._view}" data-a="view" data-v="${k}">${n}</button>`).join("")}<span class="sp"></span>${this._season && this._tb ? `<small>${esc(this._season)}</small>` : ""}`;
    if (tsn && this._view === "bracket") { this.$("#sd").innerHTML = this._all ? this._bracket() : `<div class="msg">${this._bad ? "The bracket is not available right now." : "Loading…"}</div>`; return; }
    const hoops = sport === "basketball" && !tsn, cols = (tsn ? COLS.tsn : COLS[sport]).filter(([, k]) => k !== "gamesBehind" || hoops || this._view === "division");   // ESPN's games back counts from the division leader
    const gb = (g, r) => { const L = g.top || g.rows[0], w = (x, k) => x.s[k]?.value ?? 0, n = (w(L, "wins") - w(r, "wins") + w(r, "losses") - w(L, "losses")) / 2; return n <= 0 ? "–" : String(n); };   // basketball: from the leader of the table shown
    const row = (g) => (r, n) => `<tr class="${this._me(r.t.abbreviation) ? "me" : ""} ${[].concat(g.cut || []).includes(n) ? "cut" : ""}"><td><div>${g.rank ? `<span class="rk">${g.rank + n}</span>` : ""}${this._logo(r.t.logos?.[0]?.href)}${esc(r.t.shortDisplayName || r.t.displayName)}</div></td>${cols.map(([, k]) => `<td>${esc(hoops && k === "gamesBehind" ? gb(g, r) : r.s[k]?.displayValue ?? "")}</td>`).join("")}</tr>`;
    this.$("#sd").innerHTML = this._groups(this._view).map(([h, G]) => `<div class="dv">${h ? `<div class="ch">${esc(h)}</div>` : ""}${G.map((g) => `<div class="sec"><table class="${cols.length > 5 ? "" : "few"}"><tr><th>${esc(g.name)}</th>${cols.map(([h]) => `<th>${h}</th>`).join("")}</tr>${g.rows.map(row(g)).join("")}</table></div>`).join("")}</div>`).join("") + (sport === "soccer" ? this._zones() : "") || `<div class="msg">${this._tb ? "Standings are not available right now." : "Loading…"}</div>`;
  }
  _zones() {                                                                 // "Champions League 1–4 · Europa League 5 · Relegation 18–20", from ESPN's notes
    const R = (this._tb || []).flatMap((g) => g.rows).sort((x, y) => (x.s.rank?.value ?? 0) - (y.s.rank?.value ?? 0)), Z = [];
    R.forEach((r, i) => { if (!r.z) return; const z = Z[Z.length - 1]; if (z && z.n === r.z && z.b === i) z.b = i + 1; else Z.push({ n: r.z, a: i + 1, b: i + 1 }); });
    return Z.length ? `<div class="zn">${Z.map((z) => `${esc(z.n)} ${z.a}${z.b > z.a ? `–${z.b}` : ""}`).join(" · ")}</div>` : "";
  }
  on_lg({ i }) { this._l = this._c.leagues[i]; history.replaceState(history.state, "", `${location.pathname}?league=${encodeURIComponent(this._l.name)}`); this._reset(); }
  on_move({ n }) { const w = this._range(); this._d = Number(n) ? iso(plus(day(this._d), Number(n) * (+w[0] === +w[1] ? 1 : 7))) : this._now(); this._ev = null; this._draw(); this._scores(); }
  on_tv() { go(`/${location.pathname.split("/")[1]}/watch`); }
}

/* ---------- Chores: leaderboard, and editing for Home Assistant admins ---------- */
class Leaders extends Page {
  get css() { return `#pg{height:auto;min-height:0;padding:0}ha-card{padding:16px 18px}#sub{font-size:17px}#ld{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;margin-top:12px}
.p{display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:var(--wt-row-radius,16px);background:color-mix(in srgb,var(--c) var(--wt-row-tint,15%),transparent)}.p i{position:relative;width:58px;height:58px;flex:none;border-radius:var(--wt-icon-radius,50%);display:grid;place-items:center;color:#fff;font:800 26px var(--wt-font,inherit);background:color-mix(in srgb,var(--c) 88%,#000)}.p i span{position:absolute;right:-8px;bottom:-6px;min-width:28px;height:28px;border-radius:14px;display:grid;place-items:center;font-size:15px;background:#6b7280}.p.r1 i span{background:#B8860B}.p.r2 i span{background:#78828f}.p.r3 i span{background:#9A5B2C}
.x{flex:1;min-width:0}.x b{font-size:21px}.x em{float:right;font-style:normal;font-size:24px;font-weight:800}.x small{display:block;font-size:16px}u{display:block;height:8px;margin:7px 0 5px;border-radius:9px;background:var(--wt-track,rgba(128,128,128,.3));overflow:hidden}u s{display:block;height:100%;border-radius:9px;background:var(--c)}
.t{display:flex;width:100%;align-items:center;gap:12px;min-height:62px;padding:8px 16px;margin-bottom:8px;border-radius:18px;background:var(--wt-column,rgba(128,128,128,.14));text-align:left}.t b{flex:1;font-size:19px;min-width:0;overflow-wrap:anywhere}.t small{font-size:16px}.t em{font-style:normal;font-weight:800;font-size:18px;min-width:74px;text-align:right}
#box label{display:block;margin:16px 0 8px;font-size:17px;font-weight:700;color:var(--wt-muted)}#box input{width:100%}#pv{min-width:120px;text-align:center;font-size:34px;font-weight:800}.bar .btn.st{font-size:26px;width:60px;height:60px;border-radius:30px}`; }
  frame() { return `<ha-card><div class="bar"><h2>Leaderboard</h2><small class="sp" id="sub"></small><span id="pin"></span><button class="btn" data-a="all">${icon("pencil")}Edit chores</button></div><div id="ld"></div></ha-card>`; }
  start() { this._k = null; this.tick(); }
  _a() { return this._h.states[this._c.entity]?.attributes || {}; }
  _open() { const x = this._c.exclude_labels || []; return (this._a().tasks || []).filter((t) => !(t.labels || []).some((l) => x.includes(l.name ?? l))); }
  _who(id) { return this._c.people.find((p) => p.id === id)?.name || "Anyone"; }
  tick() {
    const pin = this._h.user?.is_admin ? "" : this._h.states["binary_sensor.wall_pin_unlocked"]?.state === "on" ? `<button class="btn" data-a="lockpin">${icon("lock-open-variant")}Lock</button>` : `<button class="btn" data-a="unlock" title="Unlock to edit chores">${icon("lock")}Grown-ups</button>`;
    if (pin !== this._pin) { this._pin = pin; this.$("#pin").innerHTML = pin; }
    const end = new Date(); end.setHours(24, 0, 0, 0); const a = this._a(), open = this._open();
    const ps = this._c.people.map((p) => ({ ...p, pts: Math.round(Number(this._h.states[p.points]?.state) || 0), n: (a.completed_tasks || []).filter((t) => t.completed_by === p.id).length,
      left: open.filter((t) => t.assigned_to === p.id && (!t.next_due_date || new Date(t.next_due_date) <= end)).reduce((s, t) => s + (t.points || 0), 0) })).sort((x, y) => y.pts - x.pts);
    const k = JSON.stringify(ps); if (k === this._k) return; this._k = k;
    const top = ps[0]?.pts || 0, lead = ps.filter((p) => p.pts === top);
    this.$("#sub").textContent = !top ? "No points yet. Finish a chore to get on the board!" : lead.length > 1 ? `${lead.map((p) => p.name).join(" and ")} are tied for first` : `${lead[0].name} is in the lead`;
    this.$("#ld").innerHTML = ps.map((p) => { const r = 1 + ps.filter((q) => q.pts > p.pts).length;
      return `<div class="p r${top ? r : 0}" style="--c:${esc(p.color)}"><i>${esc(p.name[0])}${top ? `<span>${r}</span>` : ""}</i><div class="x"><em>${p.pts}</em><b>${esc(p.name)}</b><u><s style="width:${top ? (p.pts / top) * 100 : 0}%"></s></u><small>${p.n} done this week${p.left ? ` · ${p.left} to earn today` : ""}</small></div></div>`; }).join("");
  }
  on_unlock() { window.wallPin?.ask("edit chores"); }
  on_lockpin() { window.wallPin?.lock(); }
  async on_all() {
    if (!(await window.wallPin?.ask("edit chores"))) return;
    const l = this._open().sort((x, y) => (x.assigned_to ?? 99) - (y.assigned_to ?? 99) || x.name.localeCompare(y.name));
    this._sheet(`<header><h2>Edit chores</h2>${X}</header>${l.map((t) => `<button class="t" data-a="edit" data-id="${t.task_id}"><b>${esc(t.name)}</b><small>${esc(this._who(t.assigned_to))}</small><em>${t.points || 0} pts</em></button>`).join("") || `<div class="msg">No chores yet.</div>`}`);
  }
  on_edit({ id }) {
    const t = this._open().find((x) => x.task_id === Number(id)); if (!t) return;
    this._e = { id: t.task_id, pts: t.points || 0, who: t.assigned_to ?? null, name: t.name, old: { pts: t.points || 0, who: t.assigned_to ?? null, name: t.name } };
    this._sheet(`<header><h2>Edit chore</h2>${X}</header><label for="nm">Name</label><input type="text" id="nm" value="${esc(t.name)}"><label>Points</label><div class="bar"><button class="btn st" data-a="add" data-n="-1" aria-label="One less">−</button><span id="pv">${this._e.pts}</span><button class="btn st" data-a="add" data-n="1" aria-label="One more">+</button>${[0, 5, 10, 15, 20].map((n) => `<button class="btn" data-a="set" data-n="${n}">${n}</button>`).join("")}</div><label>Who does it</label><div class="bar" id="wh"></div><div class="bar" style="margin-top:26px"><button class="btn" data-a="all">${icon("arrow-left")}All chores</button><button class="btn" data-a="deltask">${icon("delete")}Delete</button><span class="sp"></span><button class="btn main" data-a="save">Save</button></div>`);
    this._people();
  }
  _people() { this.$("#wh").innerHTML = [...this._c.people, { id: null, name: "Anyone" }].map((p) => `<button class="btn ${p.id === this._e.who ? "on" : ""}" data-a="who" data-id="${p.id ?? ""}" aria-pressed="${p.id === this._e.who}">${esc(p.name)}</button>`).join(""); }
  on_who({ id }) { this._e.who = id ? Number(id) : null; this._people(); }
  on_set({ n }) { this._e.pts = Math.max(0, Number(n)); this.$("#pv").textContent = this._e.pts; }
  on_add({ n }) { this.on_set({ n: this._e.pts + Number(n) }); }
  async on_save(_, b) {                                                     // send only what changed
    const e = this._e, name = this.$("#nm").value.trim(), d = {};
    if (name && name !== e.old.name) d.name = name; if (e.pts !== e.old.pts) d.points = e.pts; if (e.who !== e.old.who) d.assigned_to = e.who;
    if (!Object.keys(d).length) return this._close();
    b.disabled = true; const r = await this._do(this._admin("update_task", { task_id: e.id, config_entry_id: this._a().config_entry_id, ...d }), "Saved"); b.disabled = false;
    if (r) this._close();
  }
  _admin(service, data) { return this._h.connection.sendMessagePromise({ type: "wall_admin/call", domain: "donetick", service, data }); }   // checked against the wall PIN by the server
  async on_deltask(_, b) { if (!this._sure(b, "Tap again to delete")) return; if (await this._do(this._admin("delete_task", { task_id: this._e.id, config_entry_id: this._a().config_entry_id }), "Deleted")) this.on_all(); }
}

/* ---------- taps on the Family page's other cards ----------
 * The calendar and score cards have no "open a page" option, so their taps are caught first.
 * Calendar: a day opens the Day page; on Home the title opens the full-screen Calendar page; events, weather badges
 * and Schedule's time slots keep their own action. */
window.addEventListener("click", (e) => {
  if (!location.pathname.startsWith(HOME)) return;
  const path = e.composedPath(), base = `/${location.pathname.split("/")[1]}`, is = (q) => path.find((n) => n.matches?.(q));
  const score = is("teamtracker-card"), cal = is("daylight-calendar-card"); let to;
  if (score) to = `${base}/sports?league=${encodeURIComponent(document.querySelector("home-assistant")?.hass?.states[score._config?.entity]?.attributes.league || "")}`;
  else if (cal && cal.hasAttribute("data-wall-open") && is(".header-title-wrap")) to = `${base}/calendar`;   // Home's calendar title: the full-screen page
  else if (cal && !is(".event,.week-compact-event,.week-standard-event,.all-day-event,.agenda-event,.day-badge-action,.day-time-slot,button,input,select,a")) {
    const d = is(".day-cell,.week-day-column,.week-standard-day-column,.agenda-day-row,[data-date]"), t = d && new Date(d.getAttribute("data-date"));
    if (t && !isNaN(t)) to = `${base}/day?d=${iso(t)}`;
  }
  if (to) { e.stopImmediatePropagation(); e.preventDefault(); go(to); }
}, true);
for (const [n, c] of [["wall-day-card", Day], ["wall-shopping-card", Shopping], ["wall-list-card", ListTile], ["wall-meals-card", Meals], ["wall-sports-card", Sports], ["wall-leaders-card", Leaders]]) if (!customElements.get(n)) customElements.define(n, c);
