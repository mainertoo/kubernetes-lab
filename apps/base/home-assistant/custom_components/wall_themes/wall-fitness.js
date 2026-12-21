/* wall-fitness — the family wall's Fitness page: each person's Apple Watch rings, their week, a Move
 * streak, and 30 days per ring. Data: the Home Assistant iPhone app's Apple Health sensors
 * (sensor.<phone>_active_energy, _exercise_time, _stand_hours and the three goals). Today comes from
 * the live sensors; earlier days from Home Assistant's long-term statistics, so history starts the
 * day a phone's sensors were turned on. Workouts come from Health Auto Export through fitness.py
 * (wall_fitness/subscribe); a person's are those whose automation name contains their name, or `workouts`.
 * Config: people: [{name, color, device: "<phone>", workouts?: "<automation name part>"}]. */
await customElements.whenDefined("wall-day-card");
const Page = Object.getPrototypeOf(customElements.get("wall-day-card")), { esc } = Page;
const icon = (i) => `<ha-icon icon="mdi:${i}"></ha-icon>`;
const X = `<button class="btn sq" data-a="close" aria-label="Close">${icon("close")}</button>`;
const DAYS = 30, pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const back = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
// The Fitness app's ring colours; the first of each pair is a darker step that holds up on light themes.
const RINGS = [
  { k: "move", n: "Move", v: "active_energy", g: "move_goal", u: "kcal", c: ["#D8164B", "#FA2A5D"] },
  { k: "exercise", n: "Exercise", v: "exercise_time", g: "exercise_goal", u: "min", c: ["#4A9612", "#A3F02E"] },
  { k: "stand", n: "Stand", v: "stand_hours", g: "stand_goal", u: "h", c: ["#0B93A6", "#2EE6EC"] },
];
const SPORT = [[/snowboard/i, "snowboard"], [/ski/i, "ski"], [/run/i, "run"], [/walk/i, "walk"], [/hik/i, "hiking"], [/cycl|bik/i, "bike"], [/swim/i, "swim"], [/yoga|pilates/i, "yoga"], [/strength|weight|core/i, "weight-lifter"], [/interval|hiit/i, "lightning-bolt"], [/row/i, "rowing"], [/tennis|pickle|padel/i, "tennis"], [/golf/i, "golf"], [/soccer/i, "soccer"], [/basketball/i, "basketball"], [/hockey|skat/i, "hockey-sticks"], [/danc/i, "dance-ballroom"], [/elliptical|stair/i, "stairs"]];
const EXTRA = [["health_steps", "Steps", "shoe-print"], ["sleep_duration", "Sleep last night", "sleep"], ["resting_heart_rate", "Resting heart rate", "heart-pulse"]];

class Fitness extends Page {
  get css() { return `#bar{flex-wrap:nowrap}#sum{font-size:20px;font-weight:700}#sum small{font-size:16px;color:var(--wt-muted);font-weight:600;margin-left:8px}
#people{flex:1;min-height:0;display:grid;gap:14px;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column}ha-card{display:flex;flex-direction:column;gap:16px;min-height:0;overflow-y:auto;text-align:left;color:inherit;font:inherit}button.pc{cursor:pointer}
.hd{display:flex;align-items:center;gap:12px}.hd b{font-size:30px;font-weight:var(--wt-weight,700);flex:1;min-width:0}.dot{width:16px;height:16px;border-radius:50%;flex:none}.badge{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:18px;background:var(--wt-track,#8884);font-size:16px;font-weight:700;white-space:nowrap;--mdc-icon-size:19px}
.now{display:flex;align-items:center;gap:22px}.now svg{flex:none;width:min(46%,250px);height:auto}.rl{flex:1;min-width:0;display:flex;flex-direction:column;gap:14px}.rl div{display:flex;flex-direction:column}.rl span{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:700}.rl i{width:12px;height:12px;border-radius:50%;flex:none}.rl b{font-size:34px;line-height:1.1;font-weight:var(--wt-weight,700)}.rl b small{font-size:18px;color:var(--wt-muted);font-weight:600}.rl em{font-style:normal;font-size:15px;color:var(--wt-muted);font-weight:600}
.wk{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;text-align:center;font-size:14px;font-weight:700;color:var(--wt-muted)}.wk div{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 0;border-radius:14px}.wk div.td{background:var(--wt-today,var(--secondary-background-color));color:var(--wt-text,inherit)}.wk svg{width:100%;max-width:54px;height:auto}
.x{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.x div{padding:12px 14px;border-radius:18px;background:var(--wt-column,var(--secondary-background-color));min-width:0;--mdc-icon-size:20px}.x b{display:block;font-size:24px;line-height:1.2}.x small,.ft{font-size:14px;color:var(--wt-muted);font-weight:600}.ft{margin-top:auto;display:flex;gap:8px;align-items:center;--mdc-icon-size:18px}.ft.old{color:var(--wt-warm,#E8763F)}
.none{display:grid;place-items:center;align-content:center;gap:14px;text-align:center;font-size:19px;line-height:1.45;flex:1;color:var(--wt-muted);--mdc-icon-size:64px}.none b{color:var(--wt-text,inherit);font-size:24px}
.ch{margin-top:6px;padding:16px 18px;border-radius:20px;background:var(--wt-column,var(--secondary-background-color))}.ch h3{margin:0;font-size:20px;display:flex;align-items:center;gap:9px}.ch h3 i{width:13px;height:13px;border-radius:50%}.ch h3 small{margin-left:auto;font-size:15px;color:var(--wt-muted)}.cap{font-size:16px;font-weight:600;color:var(--wt-muted);min-height:22px;margin:4px 0 6px}
.bars{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:3px;height:170px;align-items:end;border-bottom:2px solid var(--wt-track,#8886)}.bars button{position:relative;height:100%;display:flex;align-items:flex-end;justify-content:center;background:none;padding:0;border-radius:6px}.bars button.sel{background:var(--wt-track,#8883)}.bars .b{width:min(80%,22px);border-radius:4px 4px 0 0}.bars .b.so{background-image:repeating-linear-gradient(135deg,transparent 0 4px,rgba(255,255,255,.35) 4px 7px)}.bars .g{position:absolute;left:8%;right:8%;border-top:2px dashed var(--wt-text,currentColor);opacity:.55}
.dl{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:3px;font-size:13px;color:var(--wt-muted);font-weight:600;margin-top:4px}.dl span{white-space:nowrap;text-align:center}
.ct{font-size:17px;font-weight:700;margin-bottom:4px}.wl{display:flex;flex-direction:column}.wl>small{font-size:15px;color:var(--wt-muted)}.wo{display:flex;align-items:center;gap:12px;min-height:50px;padding:4px 0;border-top:1px solid var(--wt-track,#8884);--mdc-icon-size:26px}.wo span{flex:none;display:flex;flex-direction:column;min-width:0;max-width:45%}.wo b{font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wo small{font-size:14px;color:var(--wt-muted);font-weight:600}.wo em{flex:1;text-align:right;font-style:normal;font-size:15px;font-weight:600}
@media(max-width:1100px){#pg{height:auto}#people{grid-auto-flow:row}}`; }
  frame() { return `<div class="bar" id="bar"><span id="sum" class="sp"></span></div><div id="people"></div>`; }
  start() {
    this._key = null; this._load(); this._iv = setInterval(() => this._load(), 1800000); this.tick();
    this._un = this._h.connection.subscribeMessage((s) => { this._W = s.workouts; this._key = null; this.tick(); }, { type: "wall_fitness/subscribe" });
    this._un.catch((e) => console.warn("wall-fitness-card workouts:", e));
  }
  _wk(p) {                                                           // this person's workouts, newest first
    const k = String(p.workouts || p.name).toLowerCase();
    return Object.entries(this._W || {}).filter(([who]) => who.toLowerCase().includes(k)).flatMap(([, L]) => L).sort((a, b) => (a.start < b.start ? 1 : -1));
  }
  _wrow(w, day, short) {
    const s = new Date(w.start), us = this._h.config.unit_system.length === "mi", h = Math.floor((w.seconds || 0) / 3600), m = Math.round(((w.seconds || 0) % 3600) / 60);
    const when = s.toDateString() === new Date().toDateString() ? "Today" : s.toLocaleDateString([], s > back(6) ? { weekday: "short" } : { month: "short", day: "numeric" });
    const bits = [w.seconds ? (h ? `${h} h ${m} m` : `${m} min`) : "", w.kcal != null ? `${w.kcal.toLocaleString()} kcal` : "", w.km ? `${(us ? w.km / 1.609344 : w.km).toFixed(1)} ${us ? "mi" : "km"}` : "", !short && w.avg_hr ? `${w.avg_hr} bpm avg` : "", !short && w.climb_m && w.climb_m > 30 ? `${Math.round(us ? w.climb_m * 3.281 : w.climb_m).toLocaleString()} ${us ? "ft" : "m"} up` : ""].filter(Boolean);
    return `<div class="wo">${icon((SPORT.find(([r]) => r.test(w.name)) || [0, "heart-pulse"])[1])}<span><b>${esc(w.name)}</b><small>${day ? "" : `${when} · `}${s.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small></span><em>${esc(bits.join(" · "))}</em></div>`;
  }
  themed() { this._key = null; this.tick(); }
  get P() { return this._c.people || []; }
  _id(p, s) { return `sensor.${p.device}_${s}`; }
  _has(p) { return !!p.device && RINGS.some((r) => this._h.states[this._id(p, r.g)] || this._h.states[this._id(p, r.v)]); }

  async _load() {                                                    // one statistics call for everyone, a value per day
    const ids = this.P.filter((p) => p.device).flatMap((p) => RINGS.flatMap((r) => [this._id(p, r.v), this._id(p, r.g)]));
    if (!ids.length) return;
    try {
      const R = await this._h.connection.sendMessagePromise({ type: "recorder/statistics_during_period", start_time: back(DAYS).toISOString(), period: "day", statistic_ids: ids, types: ["change", "max"] });
      const H = {}; for (const [id, L] of Object.entries(R || {})) { H[id] = {}; for (const s of L) H[id][iso(new Date(s.start))] = s; }
      this._H = H; this._day = iso(new Date()); this._key = null; this.tick();
    } catch (e) { console.warn("wall-fitness-card:", e); }
  }
  // Today, from the live sensors. A total last written before midnight is yesterday's, still waiting for the phone.
  _today(p) {
    const S = this._h.states, mid = back(0), out = {};
    for (const r of RINGS) {
      const ev = S[this._id(p, r.v)], eg = S[this._id(p, r.g)], g = eg ? parseFloat(eg.state) : NaN;
      let v = ev ? parseFloat(ev.state) : NaN;
      if (ev && new Date(ev.last_updated) < mid) v = 0;
      else if (isNaN(v) && !isNaN(g)) v = 0;                         // Apple Health has nothing yet today
      out[r.k] = { v: isNaN(v) ? null : v, g: isNaN(g) || g <= 0 ? null : g };
    }
    return out;
  }
  // DAYS+1 days, oldest first; the last one is today.
  _days(p) {
    const H = this._H || {}, L = [];
    for (let n = DAYS; n >= 0; n--) {
      const d = back(n), k = iso(d), day = { d, today: !n };
      if (!n) Object.assign(day, this._today(p));
      else for (const r of RINGS) { const v = H[this._id(p, r.v)]?.[k]?.change, g = H[this._id(p, r.g)]?.[k]?.max; day[r.k] = { v: v ?? null, g: g > 0 ? g : null }; }
      L.push(day);
    }
    for (const r of RINGS) { let g = null; for (const x of L) x[r.k].g = g = x[r.k].g ?? (x[r.k].v != null ? g : null); }   // a goal carries forward on days it was not written
    return L;
  }
  _pct(x) { return x.v == null || !x.g ? null : x.v / x.g; }
  _streak(L) {                                                       // days in a row with the Move ring closed; today counts once it closes
    let n = 0; for (let i = L.length - 2; i >= 0 && (this._pct(L[i].move) ?? 0) >= 1; i--) n++;
    return n + ((this._pct(L.at(-1).move) ?? 0) >= 1 ? 1 : 0);
  }
  _rings(day, s, w, gap) {                                          // the Fitness app's three rings, outer to inner
    const c = s / 2, dk = this.dark ? 1 : 0;
    const svg = RINGS.map((r, i) => {
      const R = c - w / 2 - i * (w + gap), L = 2 * Math.PI * R, p = this._pct(day[r.k]), col = r.c[dk], a = p == null ? 0 : Math.min(p, 1), b = p > 1 ? Math.min(p - 1, 1) : 0;
      const arc = (f, st) => `<circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${(f * L).toFixed(2)} ${L.toFixed(2)}" transform="rotate(-90 ${c} ${c})" style="stroke:${st}"/>`;
      return `<circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke-width="${w}" style="stroke:${col};stroke-opacity:${p == null ? 0.1 : 0.22}"/>${a ? arc(Math.max(a, 0.004), col) : ""}${b ? arc(b, `color-mix(in srgb,${col} 72%,#000)`) : ""}`;
    }).join("");
    return `<svg viewBox="0 0 ${s} ${s}" aria-hidden="true">${svg}</svg>`;
  }
  _n(v, k) { return v == null ? "–" : k === "move" ? Math.round(v).toLocaleString() : String(Math.round(v)); }
  tick() {
    if (!this._h) return;
    if (this._H && this._day !== iso(new Date())) return this._load();
    const key = this.P.map((p) => (p.device ? Object.keys(this._h.states).filter((e) => e.startsWith(`sensor.${p.device}_`)).map((e) => this._h.states[e].last_updated + this._h.states[e].state).join() : "")).join("|") + !!this._H;
    if (key === this._key) return; this._key = key; this._draw();
  }
  _draw() {
    let closed = 0, all = 0;
    this.$("#people").innerHTML = this.P.map((p, i) => {
      if (!this._has(p)) return `<ha-card><div class="hd"><span class="dot" style="background:${esc(p.color || "#888")}"></span><b>${esc(p.name)}</b></div><div class="none">${icon("watch-variant")}<b>No rings yet</b><div>${p.device ? `Turn on Apple Health sensors in the Home Assistant app on ${esc(p.name)}’s iPhone:<br>Settings › Companion app › Sensors › Apple Health Sensors.` : `${esc(p.name)}’s Apple Watch needs an iPhone with the Home Assistant app.`}</div></div></ha-card>`;
      const L = this._days(p), t = L.at(-1), st = this._streak(L), wk = L.slice(-7);
      RINGS.forEach((r) => { if (t[r.k].g) { all++; if (this._pct(t[r.k]) >= 1) closed++; } });
      const ups = RINGS.map((r) => this._h.states[this._id(p, r.v)]?.last_updated).filter(Boolean).sort().at(-1), up = ups && new Date(ups), old = up && Date.now() - up > 3 * 3600e3;
      const ex = EXTRA.map(([s, n, ic]) => { const e = this._h.states[this._id(p, s)], v = e && parseFloat(e.state); if (!e || isNaN(v)) return ""; const txt = s === "sleep_duration" ? `${Math.floor(v / 60)} h ${Math.round(v % 60)} m` : s === "resting_heart_rate" ? `${Math.round(v)} bpm` : Math.round(v).toLocaleString(); return `<div>${icon(ic)}<b>${txt}</b><small>${n}</small></div>`; }).filter(Boolean);
      return `<ha-card class="pc" role="button" tabindex="0" data-a="open" data-i="${i}" aria-label="${esc(p.name)}: 30 days"><div class="hd"><span class="dot" style="background:${esc(p.color || "#888")}"></span><b>${esc(p.name)}</b>${st > 1 ? `<span class="badge">${icon("fire")}${st}-day Move streak</span>` : ""}</div>
<div class="now">${this._rings(t, 240, 30, 4)}<div class="rl">${RINGS.map((r) => { const x = t[r.k], pc = this._pct(x); return `<div><span><i style="background:${r.c[this.dark ? 1 : 0]}"></i>${r.n}</span><b>${this._n(x.v, r.k)}<small>${x.g ? ` / ${this._n(x.g, r.k)}` : ""} ${r.u}</small></b>${pc != null ? `<em>${pc >= 1 ? "Closed" : `${Math.round(pc * 100)}%`}</em>` : x.g ? "" : `<em>No goal yet</em>`}</div>`; }).join("")}</div></div>
<div class="wk">${wk.map((d) => `<div class="${d.today ? "td" : ""}">${this._rings(d, 60, 8, 2)}<span>${d.today ? "Today" : d.d.toLocaleDateString([], { weekday: "short" })}</span></div>`).join("")}</div>
${ex.length ? `<div class="x">${ex.join("")}</div>` : ""}${this._W ? (() => { const all = this._wk(p), W = all.filter((w) => new Date(w.start) >= back(6)).slice(0, 3); return all.length || Object.keys(this._W).length ? `<div class="wl"><div class="ct">Workouts this week</div>${W.map((w) => this._wrow(w, false, true)).join("") || `<small>None yet this week</small>`}</div>` : ""; })() : ""}<div class="ft ${old ? "old" : ""}">${icon(old ? "clock-alert-outline" : "cellphone-check")}${up ? `${old ? "Phone last sent" : "Updated"} ${up.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${up < back(0) ? ` ${up.toLocaleDateString([], { weekday: "short" })}` : ""}${old ? " · it sends again when unlocked" : ""}` : "Waiting for the phone"}</div></ha-card>`;
    }).join("");
    this.$("#sum").innerHTML = all ? `Today the family has closed ${closed} of ${all} rings<small>Tap a person for 30 days</small>` : "Fitness";
    if (this._open != null && this.$("#sheet").classList.contains("open")) this._detail();
  }
  on_open(d) { this._open = Number(d.i); this._sel = null; this._detail(); }
  on_close() { this._open = null; this._close(); }
  on_bar(d) { this._sel = Number(d.n) === this._sel ? null : Number(d.n); this._detail(); }
  _detail() {
    const p = this.P[this._open]; if (!p || !this._has(p)) return this.on_close();
    const L = this._days(p), first = L.findIndex((x) => RINGS.some((r) => x[r.k].v != null)), D = L.slice(Math.max(L.length - DAYS, Math.min(first, L.length - 7))), y = this.$("#box")?.scrollTop;
    const charts = RINGS.map((r) => {
      const V = D.map((x) => x[r.k]), have = V.filter((x) => x.v != null && !D[V.indexOf(x)]?.today), met = have.filter((x) => this._pct(x) >= 1).length, avg = have.length ? have.reduce((s, x) => s + x.v, 0) / have.length : null;
      const top = Math.max(1, ...V.map((x) => Math.max(x.v || 0, (x.g || 0) * 1.15))), col = r.c[this.dark ? 1 : 0], s = this._sel;
      const cap = s != null && D[s] ? `${D[s].today ? "Today so far" : D[s].d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}: ${V[s].v == null ? "no data" : `${this._n(V[s].v, r.k)} ${r.u}${V[s].g ? ` of ${this._n(V[s].g, r.k)}` : ""}`}` : avg != null ? `Average ${this._n(avg, r.k)} ${r.u} a day · goal met ${met} of ${have.length} days` : "History starts the first full day after the sensors were turned on.";
      return `<div class="ch"><h3><i style="background:${col}"></i>${r.n}<small>${r.u === "h" ? "hours" : r.u}, dashed line = goal</small></h3><div class="cap">${esc(cap)}</div><div class="bars">${V.map((x, i) => `<button class="${i === s ? "sel" : ""}" data-a="bar" data-n="${i}" aria-label="${esc(D[i].d.toLocaleDateString([], { month: "short", day: "numeric" }))}: ${x.v == null ? "no data" : `${this._n(x.v, r.k)} ${r.u}`}">${x.g ? `<span class="g" style="bottom:${(x.g / top) * 100}%"></span>` : ""}${x.v ? `<span class="b ${D[i].today ? "so" : ""}" style="height:${Math.max(1.5, (x.v / top) * 100)}%;background-color:${col}"></span>` : ""}</button>`).join("")}</div>
<div class="dl">${D.map((x, i) => `<span>${x.today ? "Today" : (D.length - 1 - i) % 7 === 0 ? x.d.toLocaleDateString([], { month: "short", day: "numeric" }) : ""}</span>`).join("")}</div></div>`;
    }).join("");
    this._sheet(`<header><span class="dot" style="background:${esc(p.color || "#888")}"></span><h2>${esc(p.name)}, last ${D.length} days</h2>${X}</header>${charts}${(() => { const s = this._sel != null && D[this._sel], W = this._wk(p).filter((w) => { const d = new Date(w.start); return s ? d.toDateString() === s.d.toDateString() : d >= back(DAYS - 1); }); return this._W && (W.length || this._wk(p).length) ? `<div class="ch"><h3>${icon("run-fast")}Workouts${s ? `, ${s.today ? "today" : esc(s.d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }))}` : `, last ${DAYS} days`}<small>${W.length}</small></h3>${W.map((w) => this._wrow(w, !!s)).join("") || `<div class="cap">No workouts that day</div>`}</div>` : ""; })()}<p class="ft" style="margin-top:14px">Tap a bar to see that day. Days before the phone’s Apple Health sensors were on have no data.</p>`, true);
    if (y) this.$("#box").scrollTop = y;
  }
}
if (!customElements.get("wall-fitness-card")) customElements.define("wall-fitness-card", Fitness);
