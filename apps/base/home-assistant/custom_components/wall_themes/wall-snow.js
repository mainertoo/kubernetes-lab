/* wall-snow — the family wall's Snow page: one button per mountain, its report, and a comparison.
 * Data: wall_snow/* (snow.py). Values arrive metric and are shown in Home Assistant's units. */
await customElements.whenDefined("wall-day-card");
const Page = Object.getPrototypeOf(customElements.get("wall-day-card")), { esc } = Page;
const icon = (i) => `<ha-icon icon="mdi:${i}"></ha-icon>`;
const X = `<button class="btn sq" data-a="close" aria-label="Close">${icon("close")}</button>`;
const SKY = { SUN: "weather-sunny", MOSTLY_SUNNY: "weather-partly-cloudy", SLIGHTLY_CLOUDY: "weather-partly-cloudy", CLOUDY: "weather-cloudy", SNOW: "weather-snowy-heavy", RAIN: "weather-pouring", FOG: "weather-fog" };
const day = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const falls = (d) => (d.ahead ? d.snow : d.expected ?? null);                      // still to come


/* ---------- trail maps: runs and lifts from OpenStreetMap (trails.py), and the resort's own map ---------- */
const DIFF = {
  north_america: { novice: ["#2E9A4E", "Beginner"], easy: ["#2E9A4E", "Easy (green circle)"], intermediate: ["#2B6FD6", "Intermediate (blue square)"], advanced: ["K", "Advanced (black diamond)"], expert: ["K", "Expert (double black)", "9 5"], freeride: ["#E8763F", "Off-piste", "4 5"], extreme: ["#E8763F", "Extreme", "4 5"] },
  europe: { novice: ["#2B6FD6", "Beginner (blue)"], easy: ["#2B6FD6", "Easy (blue)"], intermediate: ["#D63A2F", "Intermediate (red)"], advanced: ["K", "Advanced (black)"], expert: ["K", "Expert", "9 5"], freeride: ["#E8763F", "Freeride (orange)", "4 5"], extreme: ["#E8763F", "Extreme", "4 5"] },
  japan: { novice: ["#2E9A4E", "Beginner (green)"], easy: ["#2E9A4E", "Easy (green)"], intermediate: ["#D63A2F", "Intermediate (red)"], advanced: ["K", "Advanced (black)"], expert: ["K", "Expert", "9 5"], freeride: ["#E8763F", "Off-piste", "4 5"], extreme: ["#E8763F", "Extreme", "4 5"] },
};
const LIFT = { cable_car: "Cable car", gondola: "Gondola", mixed_lift: "Gondola and chairs", chair_lift: "Chairlift", drag_lift: "Surface lift", "t-bar": "T-bar", "j-bar": "J-bar", platter: "Platter", rope_tow: "Rope tow", magic_carpet: "Magic carpet" };
const GENERIC = new Set(["express", "lift", "chair", "chairlift", "quad", "six", "pack", "high", "speed", "gondola", "the", "detachable", "triple", "double", "t", "bar", "tbar", "surface", "tow", "carpet", "magic"]);
const toks = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && !GENERIC.has(w)));
const same = (a, b) => { if (!a.size || !b.size) return false; for (const w of a) if (!b.has(w)) { for (const v of b) if (!a.has(v)) return false; return true; } return true; };

class Snow extends Page {
  get css() { return `#bar{flex-wrap:nowrap}#chips{display:flex;gap:9px;overflow-x:auto;flex:0 1 auto;scrollbar-width:none}#chips .btn{flex:none;font-size:18px;min-height:54px}#bar>.btn{flex:none;min-height:54px}
#body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,30fr) minmax(0,42fr) minmax(0,28fr);gap:14px}#body.one{display:block;overflow-y:auto}.c{display:flex;flex-direction:column;gap:14px;min-height:0;min-width:0}ha-card{display:block}.grow{flex:1;min-height:0;display:flex;flex-direction:column}
.nm{font-size:34px;font-weight:var(--wt-weight,700);line-height:1.1}.pill{display:inline-flex;align-items:center;gap:7px;padding:7px 14px;border-radius:18px;font-size:16px;font-weight:700;background:var(--wt-track,#8884)}.pill.o{background:#2E7D4F;color:#fff}.pill.x{background:#B23A3A;color:#fff}.warn{display:flex;gap:8px;align-items:center;font-weight:700;color:var(--wt-warm,#E8763F);margin-top:10px}
.big{display:flex;align-items:baseline;gap:10px;margin:14px 0 4px}.big b{font-size:76px;line-height:.95;font-weight:var(--wt-weight,700)}.big span{font-size:20px;font-weight:700;color:var(--wt-muted)}.t{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.t div,.m{padding:12px 14px;border-radius:18px;background:var(--wt-column,var(--secondary-background-color));min-width:0}.t b{display:block;font-size:26px;line-height:1.15}.t small,.m small{font-size:14px;color:var(--wt-muted);font-weight:600}.ct{font-size:18px;font-weight:700;margin:0 0 10px;display:flex;align-items:center;gap:9px}.ct small{margin-left:auto;font-size:14px;color:var(--wt-muted)}
.m{margin-top:10px}.m .l{display:flex;justify-content:space-between;font-size:18px;font-weight:700}.m .l small{font-size:16px}.mt{height:10px;border-radius:6px;background:var(--wt-track,#8884);overflow:hidden;margin-top:8px}.mt i{display:block;height:100%;border-radius:6px;background:var(--wt-accent,var(--primary-color))}
#ch{flex:1;min-height:150px;display:grid;gap:4px;align-items:end}.d{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0;font-size:14px;font-weight:600;border-radius:12px;padding:4px 0}.d.td{background:var(--wt-today,var(--secondary-background-color))}.d .v{font-size:17px;font-weight:700;min-height:22px}.d .b{width:min(70%,34px);border-radius:4px 4px 0 0;background:var(--wt-accent,var(--primary-color));flex:none}.d .b.fc{background:repeating-linear-gradient(135deg,var(--wt-accent,var(--primary-color)) 0 4px,color-mix(in srgb,var(--wt-accent,var(--primary-color)) 45%,transparent) 4px 9px)}.d .a{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;width:100%;border-bottom:2px solid var(--wt-track,#8886);min-height:0}.d ha-icon{--mdc-icon-size:21px;margin:7px 0 3px;color:var(--wt-muted)}.d small{font-size:13px;color:var(--wt-muted);white-space:nowrap}
.key{display:inline-flex;gap:6px;align-items:center}.key i{width:14px;height:14px;border-radius:3px;background:var(--wt-accent,var(--primary-color))}.key i.fc{background:repeating-linear-gradient(135deg,var(--wt-accent,var(--primary-color)) 0 3px,color-mix(in srgb,var(--wt-accent,var(--primary-color)) 45%,transparent) 3px 6px)}
.r{display:flex;align-items:center;gap:12px;min-height:44px;padding:4px 2px;border-top:1px solid var(--wt-track,#8884);font-size:17px;font-weight:600}.r:first-child{border:0}.r>span:first-of-type{flex:1;min-width:0}.r small{font-size:15px;color:var(--wt-muted)}.gr{font-size:14px;font-weight:700;color:var(--wt-muted);padding:12px 0 2px}.st{display:inline-flex;gap:6px;align-items:center;font-size:15px;white-space:nowrap;--mdc-icon-size:18px}.st.o{color:var(--sn-ok)}.st.w{color:var(--wt-warm,#E8763F)}.st.x{color:var(--wt-muted)}
#tabs{display:flex;gap:8px;margin-bottom:10px}#tabs .btn{flex:1;min-height:46px;padding:0 10px;font-size:16px}.say{font-size:18px;line-height:1.45;white-space:pre-line;font-weight:500}
#all{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:14px}#all button{text-align:left;padding:20px;border-radius:var(--wt-radius,24px);background:var(--wt-card,var(--ha-card-background,#222));box-shadow:var(--wt-shadow,none);color:inherit}#all .hd{display:flex;align-items:center;gap:10px;margin-bottom:14px}#all .hd b{font-size:25px;flex:1;min-width:0}.empty{display:grid;place-items:center;align-content:center;gap:16px;height:100%;text-align:center;font-size:20px;--mdc-icon-size:80px}.empty .btn{--mdc-icon-size:24px;font-size:20px;min-height:60px}
#q{width:100%}.f{display:flex;align-items:center;gap:12px;min-height:60px;border-top:1px solid var(--wt-track,#8884);font-size:19px;font-weight:700}.f span{flex:1;min-width:0}.f small{display:block;color:var(--wt-muted);font-weight:600}#found{margin-top:12px;height:min(430px,50vh);overflow-y:auto}#tm{display:flex;flex-direction:column;height:100%;gap:10px;min-height:0}#tm .bar{flex-wrap:wrap;gap:10px}#tm .nm{font-size:30px}#mv{flex:1;min-height:0;position:relative;overflow:hidden;border-radius:var(--wt-radius,24px);background:var(--wt-card,var(--ha-card-background,#222));box-shadow:var(--wt-shadow,none);touch-action:none;user-select:none}#mv svg,#mv img{position:absolute;inset:0;width:100%;height:100%;display:block}#mv img{object-fit:contain;transform-origin:0 0}#mv iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff}#mv .zm{position:absolute;right:14px;top:14px;display:flex;flex-direction:column;gap:10px;z-index:2}#mv .zm .btn{width:58px;height:58px;padding:0;justify-content:center;font-size:28px;box-shadow:0 2px 10px rgba(0,0,0,.25)}#mv .cr{position:absolute;left:12px;bottom:10px;font-size:12px;color:var(--wt-muted);background:var(--wt-card,var(--ha-card-background));padding:3px 8px;border-radius:8px;z-index:2}#mv .info{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);max-width:calc(100% - 40px);display:flex;align-items:center;gap:12px;padding:12px 20px;border-radius:22px;background:var(--wt-solid,#222);color:var(--wt-text);font-size:19px;font-weight:700;box-shadow:0 6px 24px rgba(0,0,0,.35);z-index:3}#mv .info small{font-size:16px;color:var(--wt-muted);font-weight:600}#mv .info i{width:16px;height:16px;border-radius:50%;flex:none}.lg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:15px;font-weight:600;color:var(--wt-muted);align-items:center}.lg span{display:inline-flex;gap:6px;align-items:center}.lg i{width:22px;height:5px;border-radius:3px}.lg i.dash{background:repeating-linear-gradient(90deg,currentColor 0 6px,transparent 6px 10px)!important}#mf{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;flex:0 1 auto}#mf .btn{flex:none;min-height:48px;font-size:16px}#mv text{font-weight:700;font-family:var(--wt-font,sans-serif);paint-order:stroke;stroke-linejoin:round;pointer-events:none}@media(max-width:1100px){#pg{height:auto}#body{display:flex;flex-direction:column}#all{grid-template-columns:1fr}#ch{min-height:230px}}`; }
  frame() { return `<div class="bar" id="bar"></div><div id="body"></div>`; }
  start() {
    this._sub(); this._iv = setInterval(() => this._h.connection.sendMessagePromise({ type: "wall_snow/refresh" }).catch(() => {}), 1800000);
    if (!this._S) this.$("#body").innerHTML = `<div class="msg">Loading…</div>`;
  }
  _sub() { this._un = this._h.connection.subscribeMessage((s) => { this._S = s; this._draw(); }, { type: "wall_snow/subscribe" }); this._un.catch((e) => { console.warn("wall-snow-card:", e); this.$("#body").className = "one"; this.$("#body").innerHTML = `<div class="msg">Snow reports are not available right now.</div>`; }); }
  themed() { if (this._S) { this.$("#tm")?.removeAttribute("data-id"); this._draw(); } }
  get us() { return this._h.config.unit_system.length === "mi"; }
  _len(cm, u = true) { if (cm == null) return "–"; let v = this.us ? cm / 2.54 : cm; v = v && v < 0.95 ? (v < 0.1 ? 0 : v.toFixed(1)) : Math.round(v); return `${v}${u ? (this.us ? "″" : " cm") : ""}`; }
  _deg(c) { return c == null ? "–" : `${Math.round(this.us ? (c * 9) / 5 + 32 : c)}°`; }
  _spd(k) { return this.us ? `${Math.round(k / 1.609)} mph` : `${Math.round(k)} km/h`; }
  _when(t) {
    const d = new Date(String(t || "").replace(/([+-]\d\d)(\d\d)$/, "$1:$2")); if (isNaN(d)) return { text: "", days: 0 };
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5), h = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return { days, text: `${days === 0 ? "today" : days === 1 ? "yesterday" : d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${h}` };
  }
  _pill(r) { if (r.open == null) return ""; const o = r.opening && day(r.opening.slice(0, 10)); return r.open ? `<span class="pill o">${icon("check-circle")}Open</span>` : `<span class="pill x">${icon("close-circle")}${o && o > new Date() ? `Opens ${o.toLocaleDateString([], { month: "short", day: "numeric" })}` : "Not open"}</span>`; }
  _next(r, n = 7) { return r.days.filter((d) => falls(d) != null).slice(0, n + 1).reduce((s, d) => s + falls(d), 0); }
  _draw() {
    const M = this._S.mountains, ids = M.map((m) => m.id); this.style.setProperty("--sn-ok", this.dark ? "#6FD39A" : "#1F7A45");
    if (this._cur !== "all" && !ids.includes(this._cur)) this._cur = ids[0] || null;
    this.$("#bar").innerHTML = `<div id="chips">${M.map((m) => `<button class="btn ${m.id === this._cur ? "on" : ""}" aria-pressed="${m.id === this._cur}" data-a="pick" data-m="${esc(m.id)}">${esc(m.name)}</button>`).join("")}${M.length > 1 ? `<button class="btn ${this._cur === "all" ? "on" : ""}" aria-pressed="${this._cur === "all"}" data-a="pick" data-m="all">${icon("compare-horizontal")}Compare</button>` : ""}</div><button class="btn" data-a="add">${icon("plus")}Add Mountain</button><span class="sp"></span>${M.length ? `<button class="btn" data-a="edit">${icon("pencil")}Edit</button>` : ""}`;
    const b = this.$("#body"), r = this._S.reports[this._cur]; b.className = "one";
    if (!M.length) b.innerHTML = `<div class="empty">${icon("snowflake")}<div><b>No mountains yet</b><br>Add the ones you ski, and each gets a button here.</div><button class="btn main" data-a="add">${icon("plus")}Add Mountain</button></div>`;
    else if (this._cur === "all") b.innerHTML = this._all(M);
    else if (!r) b.innerHTML = `<div class="msg">${esc(this._S.errors[this._cur] || "Getting the snow report…")}</div>`;
    else if (this._view === this._cur) this._mapView(b);
    else { b.className = ""; this._one(b, r); }
    if (this._editing && this.$("#sheet").classList.contains("open")) this._editSheet();
  }
  _all(M) {
    return `<div id="all">${M.map((m) => { const r = this._S.reports[m.id]; if (!r) return `<button data-a="pick" data-m="${esc(m.id)}"><div class="hd"><b>${esc(m.name)}</b></div><small>${esc(this._S.errors[m.id] || "Getting the snow report…")}</small></button>`;
      const deep = [r.depth.base, r.depth.mid, r.depth.summit].filter((x) => x != null);
      return `<button data-a="pick" data-m="${esc(m.id)}"><div class="hd"><b>${esc(m.name)}</b>${this._pill(r)}</div><div class="t"><div><b>${this._len(r.new.d1)}</b><small>New, 24 h</small></div><div><b>${deep.length ? (deep.length > 1 && deep[0] !== deep.at(-1) ? `${this._len(Math.min(...deep), false)}–${this._len(Math.max(...deep))}` : this._len(deep[0])) : "–"}</b><small>Depth</small></div><div><b>${this._len(this._next(r))}</b><small>Coming, 7 days</small></div><div><b>${r.lifts.open ?? "–"}${r.lifts.total ? `<small>/${r.lifts.total}</small>` : ""}</b><small>Lifts open</small></div><div><b>${r.runs.open ?? "–"}${r.runs.total ? `<small>/${r.runs.total}</small>` : ""}</b><small>Runs open</small></div><div><b>${this._len(r.new.d3)}</b><small>New, 72 h</small></div></div></button>`; }).join("")}</div>`;
  }
  _one(b, r) {
    const w = this._when(r.updated), old = r.stale || w.days > 3, meter = (n, x, i) => (x.open == null ? "" : `<div class="m"><div class="l"><span>${icon(i)} ${n}</span><span>${x.open}${x.total ? ` <small>of ${x.total}</small>` : ""}</span></div>${x.total ? `<div class="mt"><i style="width:${Math.min(100, (x.open / x.total) * 100)}%"></i></div>` : ""}</div>`);
    const T = [["lifts", "Lifts", r.lift_list.length], ["words", "Resort says", r.words], ["roads", "Roads", r.roads.length]].filter((t) => t[2]); if (!T.some((t) => t[0] === this._tab)) this._tab = T[0]?.[0];
    const y = this._id === r.id + this._tab ? this.$("#sc")?.scrollTop : 0; this._id = r.id + this._tab;
    b.innerHTML = `<div class="c"><ha-card class="grow" style="overflow-y:auto"><div class="bar"><span class="nm">${esc(r.name)}</span><span class="sp"></span>${this._pill(r)}<button class="btn" data-a="map">${icon("map-legend")}Trail map</button></div><small>${esc(r.region)}${w.text ? ` · report from ${w.text}` : ""}</small>${old ? `<div class="warn">${icon("clock-alert-outline")}${r.stale ? "No newer report could be read" : "This report is old"}</div>` : ""}
<div class="big"><b>${this._len(r.new.d1)}</b><span>new snow in 24 hours</span></div><div class="t" style="grid-template-columns:repeat(${r.season ? 3 : 2},minmax(0,1fr));margin-bottom:16px"><div><b>${this._len(r.new.d2)}</b><small>48 hours</small></div><div><b>${this._len(r.new.d3)}</b><small>72 hours</small></div>${r.season ? `<div><b>${this._len(r.season)}</b><small>This season</small></div>` : ""}</div>
${r.forecast_only ? `<div class="warn" style="margin-top:4px">${icon("weather-snowy")}No resort report for this mountain. This is the weather forecast at mid-mountain: snowfall only, no snow depth or lifts.</div>` : `<div class="ct">Snow depth${r.surface ? `<small>${esc(r.surface)}</small>` : ""}</div><div class="t">${[["base", "Base"], ["mid", "Middle"], ["summit", "Summit"]].map(([k, n]) => `<div><b>${this._len(r.depth[k])}</b><small>${n}</small></div>`).join("")}</div>`}${meter("Lifts open", r.lifts, "gondola")}${meter("Runs open", r.runs, "ski")}</ha-card></div>
<div class="c"><ha-card class="grow"><div class="ct">Snow by day<small><span class="key"><i></i>Fell</span> &nbsp; <span class="key"><i class="fc"></i>Forecast</span></small></div>${this._chart(r)}</ha-card>${r.zones.length ? `<ha-card><div class="ct">On the mountain now</div>${r.zones.map((z) => `<div class="r"><span>${esc(z.name)}${z.sky ? ` <small>${esc(z.sky)}</small>` : ""}</span><b style="font-size:24px">${this._deg(z.temp)}</b><small style="min-width:170px;text-align:right">${z.wind != null ? `Wind ${this._spd(z.wind)}${z.gust ? `, gusts ${Math.round(this.us ? z.gust / 1.609 : z.gust)}` : ""}` : ""}</small></div>`).join("")}</ha-card>` : ""}</div>
<div class="c"><ha-card class="grow">${T.length > 1 ? `<div id="tabs">${T.map(([k, n]) => `<button class="btn ${k === this._tab ? "on" : ""}" aria-pressed="${k === this._tab}" data-a="tab" data-t="${k}">${n}</button>`).join("")}</div>` : `<div class="ct">Next days</div>`}<div id="sc" class="scroll" style="flex:1">${T.length ? this._side(r) : this._days(r)}</div><small style="padding-top:10px">From ${esc(r.source)}</small></ha-card></div>`;
    if (y) this.$("#sc").scrollTop = y;
  }
  _chart(r) {
    const D = r.days.slice(0, 15), td = D.findIndex((d) => (r.today ? d.date === r.today : day(d.date).toDateString() === new Date().toDateString())), val = (d, i) => (i === td ? (d.snow || 0) + (falls(d) || 0) : d.ahead ? falls(d) : d.snow), top = Math.max(10, ...D.map((d, i) => val(d, i) || 0)); if (!D.length) return `<div class="msg">No forecast</div>`;
    return `<div id="ch" style="grid-template-columns:repeat(${D.length},minmax(0,1fr))" role="img" aria-label="${esc(D.map((d, i) => `${day(d.date).toLocaleDateString([], { weekday: "long" })} ${this._len(val(d, i))}`).join(", "))}">${D.map((d, i) => { const v = val(d, i), fell = i === td ? d.snow || 0 : d.ahead ? 0 : v || 0, come = (v || 0) - fell, pc = (x) => (x > 0.25 ? Math.max(2, (x / top) * 82) : 0), dt = day(d.date);
      return `<div class="d ${i === td ? "td" : ""}"><div class="a"><span class="v">${v == null ? "" : v > 0.25 ? this._len(v) : "0"}</span>${pc(come) ? `<div class="b fc" style="height:${pc(come)}%"></div>` : ""}${pc(fell) ? `<div class="b" style="height:${pc(fell)}%;${pc(come) ? "border-radius:0" : ""}"></div>` : ""}</div>${icon(SKY[d.sky] || "weather-cloudy")}<span>${i === td ? "Today" : dt.toLocaleDateString([], { weekday: "short" })}</span><small>${dt.getDate()}</small><small style="margin-top:5px;font-weight:700;color:inherit">${this._deg(d.hi)}</small><small>${this._deg(d.lo)}</small></div>`; }).join("")}</div>`;
  }
  _side(r) {
    if (this._tab === "words") return `<div class="say">${esc(r.words)}</div>`;
    if (this._tab === "roads") return r.roads.map((x) => `<div class="r"><span>${/^\d/.test(x.name) ? "Highway " : ""}${esc(x.name)}</span>${x.chains ? `<span class="st w">${icon("link-variant")}Chains required</span>` : ""}<span class="st ${/open/i.test(x.status) ? "o" : "w"}">${icon(/open/i.test(x.status) ? "check-circle" : "alert")}${esc(x.status)}</span></div>`).join("");
    const G = {}; r.lift_list.forEach((l) => (G[l.area] ||= []).push(l));
    return Object.entries(G).map(([a, L]) => `${a ? `<div class="gr">${esc(a)}</div>` : ""}${L.map((l) => { const o = /^open/i.test(l.status), c = /^closed/i.test(l.status); return `<div class="r"><span>${esc(l.name)}${l.wait ? ` <small>${l.wait} min wait</small>` : ""}</span><span class="st ${o ? "o" : c ? "x" : "w"}">${icon(o ? "check-circle" : c ? "minus-circle-outline" : "alert")}${esc(l.status)}</span></div>`; }).join("")}`).join("");
  }
  _days(r) { return r.days.filter((d) => falls(d) != null).map((d) => `<div class="r">${icon(SKY[d.sky] || "weather-cloudy")}<span>${day(d.date).toLocaleDateString([], { weekday: "long" })}<br><small>${this._deg(d.hi)} / ${this._deg(d.lo)}${d.gust ? ` · gusts ${this._spd(d.gust)}` : ""}</small></span><b>${this._len(falls(d))}</b></div>`).join("") || `<div class="msg">No forecast</div>`; }
  on_pick(d) { this._cur = d.m; this._view = null; this.$("#body").style.overflow = ""; this._draw(); }
  /* ----- trail map ----- */
  on_map() { this._view = this._cur; this._src = this._src || "ours"; this._sel = null; this._draw(); }
  on_report() { this._view = null; this.$("#body").style.overflow = ""; this._draw(); }
  on_src(d) { this._src = d.s; this._sel = null; this._mapView(this.$("#body"), true); }
  _mapView(b, force) {
    const id = this._cur, m = this._S.mountains.find((x) => x.id === id) || {};
    if (!force && this.$("#tm")?.dataset.id === id + this._src) return;               // already drawn; report updates leave it be
    b.className = "one"; b.style.overflow = "hidden";
    b.innerHTML = `<div id="tm" data-id="${esc(id + this._src)}"><div class="bar"><button class="btn" data-a="report">${icon("arrow-left")}Snow report</button><span class="nm">${esc(m.name || "")}</span><span class="sp"></span><button class="btn ${this._src === "ours" ? "on" : ""}" data-a="src" data-s="ours">${icon("map-legend")}Trail map</button><button class="btn ${this._src === "resort" ? "on" : ""}" data-a="src" data-s="resort">${icon("image-area")}Resort's map</button></div><div id="tmx" class="bar"></div><div id="mv"><div class="msg">Loading the map…</div></div></div>`;
    this._src === "resort" ? this._resort(id) : this._ours(id);
  }
  _ask2(type, data) { return this._h.connection.sendMessagePromise({ type, mountain: this._cur, ...data }); }
  async _ours(id) {
    const slow = setTimeout(() => { const v = this.$("#mv .msg"); if (v) v.textContent = "Drawing this mountain for the first time. This can take a minute…"; }, 2500);
    this._T ||= {}; let T;
    try { T = await (this._T[id] ||= this._ask2("wall_snow/trails").catch((e) => { delete this._T[id]; throw e; })); } catch (e) { clearTimeout(slow); if (this._cur === id && this._src === "ours" && this.$("#mv")) { this.$("#mv").innerHTML = `<div class="msg">${esc(e?.message || "The map could not be read right now.")}</div>`; if (e?.code === "pending") setTimeout(() => { if (this._cur === id && this._src === "ours" && this.$("#mv")) this._ours(id); }, 10000); } return; }
    clearTimeout(slow); if (this._cur !== id || this._src !== "ours" || !this.$("#mv")) return;
    this._data = T; this._drawMap();
  }
  _col(diff) { const c = (DIFF[this._data.area.convention] || DIFF.north_america)[diff]; if (!c) return ["#9A9A9A", "Run", ""]; return [c[0] === "K" ? (this.dark ? "#F1F1F1" : "#151515") : c[0], c[1], c[2] || ""]; }
  _liftState(name) {
    const L = this._S.reports[this._cur]?.lift_list || [], t = toks(name); if (!L.length || !t.size) return null;
    const l = L.find((x) => same(toks(x.name), t)); return l ? { open: /^open/i.test(l.status), shut: /closed|hold|stopped/i.test(l.status), status: l.status, wait: l.wait } : null;
  }
  _drawMap() {
    const T = this._data, A = T.area, mv = this.$("#mv"), W = mv.clientWidth, H = mv.clientHeight; if (!W || !H) return;
    const all = [...T.runs.map((r) => r[3]), ...T.lifts.map((l) => l[2])]; if (!all.length) { mv.innerHTML = `<div class="msg">OpenStreetMap has no runs or lifts drawn for this mountain yet.</div>`; return; }
    let lat0 = 0, lon0 = 0, n = 0; all.forEach((f) => { for (let i = 0; i < f.length; i += 2) { lon0 += f[i]; lat0 += f[i + 1]; n++; } }); lon0 /= n; lat0 /= n;
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), b = (A.bearing * Math.PI) / 180, cb = Math.cos(b), sb = Math.sin(b);
    const P = (lon, lat) => { const x = (lon - lon0) * kx, y = (lat - lat0) * 110540; return [x * cb - y * sb, -(x * sb + y * cb)]; };   // turn so the usual view is up
    const pts = (f) => { const o = []; for (let i = 0; i < f.length; i += 2) o.push(P(f[i], f[i + 1])); return o; };
    const R = T.runs.map((r) => pts(r[3])), L = T.lifts.map((l) => pts(l[2]));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; [...R, ...L].forEach((f) => f.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }));
    const k = Math.min((W - 40) / (x1 - x0 || 1), (H - 40) / (y1 - y0 || 1)), ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
    const S = (f) => f.map(([x, y]) => [(x - x0) * k + ox, (y - y0) * k + oy]), d = (f) => "M" + f.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L"), len = (f) => f.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - f[i - 1][0], p[1] - f[i - 1][1]) : 0), 0);
    const RS = R.map(S), LS = L.map(S), area = (A.outline || []).map((r) => S(r.map(([lo, la]) => P(lo, la)))), ink = this.dark ? "#DADADA" : "#3B3B3B", halo = this.dark ? "#000" : "#fff";
    this._feat = { runs: T.runs.map((r, i) => ({ name: r[0], diff: r[1], pts: RS[i] })), lifts: T.lifts.map((l, i) => ({ name: l[0], kind: l[1], pts: LS[i], st: this._liftState(l[0]) })) };
    const runs = this._feat.runs.map((r, i) => { const [c, , dash] = this._col(r.diff); return T.runs[i][2] ? `<path d="${d(r.pts)}Z" fill="${c}" fill-opacity=".16" stroke="none"/>` : `<path d="${d(r.pts)}" stroke="${c}" stroke-width="3.2" ${dash ? `stroke-dasharray="${dash}"` : ""} fill="none" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`; }).join("");
    const lifts = this._feat.lifts.map((l) => { const a = l.pts[0], z = l.pts.at(-1), dot = l.st?.open ? "#2E9A4E" : l.st?.shut ? "#9A9A9A" : ink;
      return `<path d="${d(l.pts)}" stroke="${halo}" stroke-width="5.5" fill="none" vector-effect="non-scaling-stroke" opacity=".7"/><path d="${d(l.pts)}" stroke="${ink}" stroke-width="2.6" fill="none" vector-effect="non-scaling-stroke" ${l.st?.shut ? `stroke-dasharray="6 5"` : ""}/><path d="M${a[0]} ${a[1]}h0M${z[0]} ${z[1]}h0" stroke="${dot}" stroke-width="10" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`; }).join("");
    const hits = [...this._feat.runs.map((r, i) => (T.runs[i][2] ? "" : `<path d="${d(r.pts)}" data-k="r${i}"/>`)), ...this._feat.lifts.map((l, i) => `<path d="${d(l.pts)}" data-k="l${i}"/>`)].join("");
    const seen = new Set(), labels = [];                                             // one label per name, on its longest piece
    [...this._feat.lifts.map((f, i) => ["l", i, f]), ...this._feat.runs.map((f, i) => ["r", i, f])].filter(([, , f]) => f.name).sort((a, b) => (a[0] === b[0] ? len(b[2].pts) - len(a[2].pts) : a[0] === "l" ? -1 : 1)).forEach(([t, i, f]) => {
      if (seen.has(f.name)) return; seen.add(f.name); const p = f.pts, m = p[Math.floor(p.length / 2)]; labels.push({ t, x: m[0], y: m[1], len: len(p), name: f.name, c: t === "l" ? ink : this._col(f.diff)[0] }); });
    this._labels = labels;
    const has = new Set(this._feat.runs.map((r) => r.diff)), lg = Object.entries(DIFF[A.convention] || DIFF.north_america).filter(([k]) => has.has(k) && k !== "novice").map(([k]) => { const [c, n, dash] = this._col(k); return `<span><i class="${dash ? "dash" : ""}" style="background:${c};color:${c}"></i>${esc(n.replace(/ \(.*/, ""))}</span>`; }).join("");
    const live = this._feat.lifts.some((l) => l.st?.open), shut = this._feat.lifts.some((l) => l.st?.shut);
    this.$("#tmx").innerHTML = `<div class="lg">${lg}<span><i style="background:${ink}"></i>Lift</span>${live ? `<span><i style="width:10px;height:10px;border-radius:50%;background:#2E9A4E"></i>Running now</span>` : ""}${shut ? `<span><i class="dash" style="color:${ink}"></i>Closed now</span>` : ""}</div><span class="sp"></span><small style="color:var(--wt-muted)">Tap a run or lift for its name</small>`;
    this.$("#mv").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trail map of ${esc(A.name || "")}"><g id="vw">${area.map((r) => `<path d="${d(r)}Z" fill="var(--wt-column,rgba(128,128,128,.14))"/>`).join("")}<g>${runs}</g><g>${lifts}</g><g id="sel"></g><g id="lb">${labels.map((l, i) => `<text data-i="${i}" x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" fill="${l.t === "l" ? ink : l.c}" stroke="${halo}" text-anchor="middle" dominant-baseline="middle">${esc(l.name)}</text>`).join("")}</g><g id="hit" fill="none" stroke="transparent" stroke-width="26" vector-effect="non-scaling-stroke" style="pointer-events:stroke">${hits}</g></g></svg>
<div class="zm"><button class="btn" data-a="zoom" data-z="1.6" aria-label="Zoom in">+</button><button class="btn" data-a="zoom" data-z="0.625" aria-label="Zoom out">−</button><button class="btn" data-a="zoom" data-z="0" aria-label="Whole mountain">${icon("fit-to-screen-outline")}</button></div><div class="cr">Map data © OpenStreetMap contributors (ODbL), found with OpenSkiMap</div>`;
    this._z = { s: 1, x: 0, y: 0 }; this._pan(this.$("#vw"), (z) => { this.$("#vw").setAttribute("transform", `translate(${z.x} ${z.y}) scale(${z.s})`); this._fit(); }, (e) => this._tap(e));
  }
  _fit() {                                                                        // label size fixed on screen; hide labels with no room
    const z = this._z, g = this.$("#lb"); if (!g) return; const fs = 15; g.setAttribute("font-size", fs / z.s); g.setAttribute("stroke-width", 4 / z.s);
    const box = []; g.querySelectorAll("text").forEach((t) => { const l = this._labels[t.dataset.i], w = l.name.length * fs * 0.56, sx = l.x * z.s + z.x, sy = l.y * z.s + z.y;
      let ok = l.len * z.s > w * (l.t === "l" ? 0.5 : 1.1) && sx > -w && sy > -20 && sx < this.$("#mv").clientWidth + w;
      if (ok) for (const b of box) if (Math.abs(b[0] - sx) < (w + b[2]) / 2 + 6 && Math.abs(b[1] - sy) < fs + 4) { ok = false; break; }
      if (ok) box.push([sx, sy, w]); t.style.display = ok ? "" : "none"; });
  }
  _pan(el, apply, tap) {                                                          // drag, pinch, wheel; zoom 1×–14×
    const mv = this.$("#mv"), P = new Map(), z = this._z; let start = null, moved = 0, last = null;
    const clamp = () => { z.s = Math.min(14, Math.max(1, z.s)); if (z.s === 1) { z.x = 0; z.y = 0; } };
    this._zoomAt = (f, px, py) => { if (!f) { z.s = 1; z.x = z.y = 0; } else { const s0 = z.s; z.s = Math.min(14, Math.max(1, z.s * f)); const r = z.s / s0; z.x = px - (px - z.x) * r; z.y = py - (py - z.y) * r; clamp(); } apply(z); };
    const pos = (e) => { const r = mv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    mv.onpointerdown = (e) => { if (e.target.closest(".zm,.info,.btn")) return; mv.setPointerCapture(e.pointerId); P.set(e.pointerId, pos(e)); start = P.size === 1 ? { e, t: Date.now() } : null; moved = 0; last = null; };
    mv.onpointermove = (e) => { if (!P.has(e.pointerId)) return; const p = pos(e), q = P.get(e.pointerId); P.set(e.pointerId, p);
      if (P.size === 1) { z.x += p[0] - q[0]; z.y += p[1] - q[1]; moved += Math.hypot(p[0] - q[0], p[1] - q[1]); if (z.s === 1) { z.x = z.y = 0; } apply(z); }
      else if (P.size === 2) { const [a, b] = [...P.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (last) { z.x += mid[0] - last.mid[0]; z.y += mid[1] - last.mid[1]; this._zoomAt(dist / last.dist, mid[0], mid[1]); } last = { dist, mid }; moved = 99; } };
    mv.onpointerup = mv.onpointercancel = (e) => { P.delete(e.pointerId); last = null; if (!P.size && start && moved < 10 && Date.now() - start.t < 600) tap(start.e); if (!P.size) start = null; };
    mv.onwheel = (e) => { e.preventDefault(); const [x, y] = pos(e); this._zoomAt(e.deltaY < 0 ? 1.25 : 0.8, x, y); };
    apply(z);
  }
  on_zoom(d) { const mv = this.$("#mv"); this._zoomAt?.(Number(d.z), mv.clientWidth / 2, mv.clientHeight / 2); }
  _tap(e) {
    const el = this.shadowRoot.elementFromPoint(e.clientX, e.clientY), k = el?.dataset?.k, mv = this.$("#mv"); mv.querySelector(".info")?.remove(); this.$("#sel").innerHTML = "";
    if (!k) return; const f = k[0] === "r" ? this._feat.runs[+k.slice(1)] : this._feat.lifts[+k.slice(1)], d = "M" + f.pts.map((p) => p.join(" ")).join("L");
    let dot, what;
    if (k[0] === "r") { const [c, n] = this._col(f.diff); dot = c; what = n; this.$("#sel").innerHTML = `<path d="${d}" stroke="${this.dark ? "#000" : "#fff"}" stroke-width="11" fill="none" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" stroke="${c}" stroke-width="7" fill="none" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`; }
    else { dot = f.st?.open ? "#2E9A4E" : f.st?.shut ? "#9A9A9A" : "var(--wt-muted)"; what = `${LIFT[f.kind] || "Lift"}${f.st ? ` · ${f.st.status}${f.st.wait ? `, ${f.st.wait} min wait` : ""}` : ""}`; this.$("#sel").innerHTML = `<path d="${d}" stroke="var(--wt-accent,var(--primary-color))" stroke-width="7" fill="none" vector-effect="non-scaling-stroke" stroke-linecap="round"/>`; }
    mv.insertAdjacentHTML("beforeend", `<div class="info"><i style="background:${dot}"></i><span>${esc(f.name || (k[0] === "r" ? "Unnamed run" : "Unnamed lift"))} <small>${esc(what)}</small></span></div>`);
  }
  async _resort(id) {
    let F; try { F = await this._ask2("wall_snow/trail_maps"); } catch (e) { F = null; }
    if (this._cur !== id || this._src !== "resort" || !this.$("#mv")) return;
    const mv = this.$("#mv"), host = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch (e) { return u; } };
    if (!F) { mv.innerHTML = `<div class="msg">The resort's map could not be read right now.</div>`; return; }
    const files = F.files.filter((f) => f.kind !== "page"), page = F.files.find((f) => f.kind === "page");
    if (!files.length) { this.$("#tmx").innerHTML = ""; mv.innerHTML = `<div class="msg">${page ? `This resort shows its map only on its own website:<br><b>${esc(page.url)}</b>` : F.site ? `No trail map could be found on ${esc(host(F.site))}. Some resort sites do not let other computers read them.` : "No website is known for this mountain."}</div>`; return; }
    const pick = F.pick ?? 0; this._mf = { F, pick };
    this.$("#tmx").innerHTML = `<div id="mf">${F.files.map((f, i) => (f.kind === "page" ? "" : `<button class="btn ${i === pick ? "on" : ""}" data-a="mf" data-n="${i}">${icon(f.kind === "pdf" ? "file-pdf-box" : "image")}${esc(f.name)}</button>`)).join("")}</div><span class="sp"></span><small style="color:var(--wt-muted)">From ${esc(host(F.site))}. Tap the right one; the wall remembers it.</small>`;
    this._showFile(id, pick);
  }
  async on_mf(d) { const n = Number(d.n); this.$("#mf").querySelectorAll(".btn").forEach((b) => b.classList.toggle("on", b.dataset.n === d.n)); this._ask2("wall_snow/trail_map_pick", { n }).catch(() => {}); this._showFile(this._cur, n); }
  async _showFile(id, n) {
    const f = this._mf.F.files[n], mv = this.$("#mv"); mv.innerHTML = `<div class="msg">Loading the resort's map…</div>`;
    let p; try { p = (await this._h.callWS({ type: "auth/sign_path", path: `/api/wall_snow/map/${id}/${n}`, expires: 3600 })).path; } catch (e) { mv.innerHTML = `<div class="msg">The resort's map could not be read right now.</div>`; return; }
    if (this._cur !== id || this._src !== "resort") return;
    if (f.kind === "pdf") { mv.innerHTML = `<iframe src="${esc(p)}#view=Fit&toolbar=0" title="${esc(f.name)}"></iframe>`; return; }
    mv.innerHTML = `<img alt="${esc(f.name)}" draggable="false"><div class="zm"><button class="btn" data-a="zoom" data-z="1.6" aria-label="Zoom in">+</button><button class="btn" data-a="zoom" data-z="0.625" aria-label="Zoom out">−</button><button class="btn" data-a="zoom" data-z="0" aria-label="Whole map">${icon("fit-to-screen-outline")}</button></div><div class="cr">The resort's own trail map, shown from its website</div>`;
    const img = mv.querySelector("img"); img.onerror = () => (mv.innerHTML = `<div class="msg">That file could not be shown. Try another one above.</div>`); img.src = p;
    this._z = { s: 1, x: 0, y: 0 }; this._pan(img, (z) => (img.style.transform = `translate(${z.x}px,${z.y}px) scale(${z.s})`), () => {});
  }
  on_tab(d) { this._tab = d.t; this._draw(); }
  _cmd(t, d) { return this._do(this._h.connection.sendMessagePromise({ type: `wall_snow/${t}`, ...d })); }
  on_add() {
    this._editing = false; this._sheet(`<header><h2>Add Mountain</h2>${X}</header><input type="search" id="q" placeholder="Mountain or state, like Mammoth or Utah" aria-label="Search mountains" autocomplete="off"><div id="found"><div class="msg">Type a name to search.</div></div>`);
    const q = this.$("#q"); q.focus(); q.oninput = () => { clearTimeout(this._qt); this._qt = setTimeout(() => this._find(q.value.trim()), 350); };
  }
  async _find(t) {
    const n = (this._fn = (this._fn || 0) + 1), o = this.$("#found"); if (!o) return; if (t.length < 2) return (o.innerHTML = `<div class="msg">Type a name to search.</div>`);
    let R; try { R = await this._h.connection.sendMessagePromise({ type: "wall_snow/search", query: t }); } catch (e) { R = null; } if (n !== this._fn || !this.$("#found")) return;
    this.$("#found").innerHTML = !R ? `<div class="msg">The search is not available right now.</div>` : R.map((r) => `<div class="f"><span>${esc(r.name)}<small>${esc(r.region)}${r.forecast_only ? " · weather forecast only" : ""}</small></span>${r.added ? `<small>Added</small>` : `<button class="btn main" data-a="take" data-m="${esc(r.id)}">${icon("plus")}Add</button>`}</div>`).join("") || `<div class="msg">No mountain found.</div>`;
  }
  async on_take(d, b) { b.disabled = true; b.textContent = "Adding…"; if (await this._cmd("add", { mountain: d.m })) { this._cur = d.m; this._close(); if (this._S) this._draw(); } else { b.disabled = false; b.textContent = "Add"; } }
  async on_edit() { if (!(await window.wallPin?.ask("change the mountains"))) return; this._editing = true; this._editSheet(); }
  _editSheet() { const M = this._S.mountains; if (!M.length) return this._close(); this._sheet(`<header><h2>Your mountains</h2>${X}</header>${M.map((m, i) => `<div class="f"><span>${esc(m.name)}<small>${esc(m.region || "")}</small></span><button class="btn sq" ${i ? "" : "disabled style=opacity:.3"} data-a="mv" data-m="${esc(m.id)}" data-s="-1" aria-label="Move ${esc(m.name)} earlier">${icon("arrow-up")}</button><button class="btn sq" ${i < M.length - 1 ? "" : "disabled style=opacity:.3"} data-a="mv" data-m="${esc(m.id)}" data-s="1" aria-label="Move ${esc(m.name)} later">${icon("arrow-down")}</button><button class="btn" data-a="rm" data-m="${esc(m.id)}">Remove</button></div>`).join("")}`); }
  on_mv(d) { this._cmd("move", { mountain: d.m, shift: Number(d.s) }); }
  on_rm(d, b) { if (this._sure(b, "Tap again")) this._cmd("remove", { mountain: d.m }); }
}
if (!customElements.get("wall-snow-card")) customElements.define("wall-snow-card", Snow);
