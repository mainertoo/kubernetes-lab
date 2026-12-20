/* wall-pages — the family wall's Security, Weather and Music pages.
 * Generic code: doors, rooms and cameras come from the dashboard config, the place from
 * Home Assistant. Looks come from the theme engine (wall-themes.js), loaded separately. */
await customElements.whenDefined("wall-clock-card");
const Base = Object.getPrototypeOf(customElements.get("wall-clock-card")), { CSS, esc } = Base;
const full = { getGridOptions: () => ({ columns: "full", rows: "auto" }) };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const BTN = `ha-card{border-radius:var(--wt-radius,var(--ha-card-border-radius,12px));box-shadow:var(--wt-shadow,none);border:var(--wt-border-width,0px) solid var(--wt-border-color,transparent)}.btn{min-height:48px;min-width:48px;padding:0 18px;border-radius:24px;background:var(--wt-track,rgba(128,128,128,.25));font-size:17px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:8px}.btn.main{background:var(--wt-button,var(--primary-color));color:var(--wt-button-text,#fff)}.btn:disabled{opacity:.4}
.ic{width:46px;height:46px;flex:none;border-radius:var(--wt-icon-radius,50%);display:grid;place-items:center;background:var(--wt-track,rgba(128,128,128,.25))}h2{margin:0;font-size:24px;font-weight:var(--wt-weight,700)}`;

/* ---------- Security ---------- */
const DO = { Lock: ["lock", "lock"], Unlock: ["lock", "unlock"], Open: ["cover", "open_cover"], Close: ["cover", "close_cover"] };
class Security extends Base {
  connectedCallback() { this._t = setInterval(() => this._log(), 60000); this._log(); }
  disconnectedCallback() { clearInterval(this._t); clearTimeout(this._at); this._arm = null; }
  set hass(h) { const first = !this._h; this._h = h; if (first) this._log(); this._update(); }
  data() {
    const st = (e) => (e ? this._h.states[e]?.state ?? "unavailable" : null), dead = (s) => s === "unavailable" || s === "unknown";
    const doors = this._c.doors.map((d, i) => {
      const lock = st(d.lock), contact = st(d.contact), cover = st(d.cover), parts = [];
      if (lock) parts.push(dead(lock) ? "Lock offline" : cap(lock));
      if (cover) parts.push(dead(cover) ? "Offline" : cap(cover));
      if (contact) parts.push(dead(contact) ? "Sensor offline" : contact === "on" ? "Open" : "Closed");
      const open = contact === "on" || (cover && !dead(cover) && cover !== "closed"), loose = lock && !dead(lock) && lock !== "locked";
      const verb = lock === "locked" ? "Unlock" : lock === "unlocked" ? "Lock" : cover === "closed" ? "Open" : cover === "open" ? "Close" : null;
      return { i, name: d.name, icon: d.icon, text: parts.join(" · "), open, warn: !!(open || loose), verb, has: !!(lock || cover), hold: verb === "Lock" && contact === "on", arm: this._arm === `${i}/${verb}` };
    });
    const leaks = (this._c.leaks || []).map((l) => ({ name: l.name, s: st(l.entity) }));
    return { doors, wet: leaks.filter((l) => l.s === "on").map((l) => l.name), off: leaks.filter((l) => dead(l.s)).map((l) => l.name), n: leaks.length, log: this._rows || null };
  }
  async _log() {
    if (!this._h || !this._c?.activity?.length || !this.isConnected) return;
    const names = Object.fromEntries(this._c.activity.map((a) => [a.entity, a]));
    try {
      const ev = await this._h.connection.sendMessagePromise({ type: "logbook/get_events", start_time: new Date(Date.now() - 36 * 3600e3).toISOString(), entity_ids: Object.keys(names) });
      const last = {}, out = [];
      for (const e of ev) {                                                 // repeats (after a restart) and dropouts are not news
        const a = names[e.entity_id], bell = e.entity_id.startsWith("event.");
        if (!a || !e.state || ["unavailable", "unknown", "opening", "closing", "locking", "unlocking"].includes(e.state)) continue;
        const was = last[e.entity_id]; last[e.entity_id] = e.state;
        if (was === e.state || (was === undefined && !bell)) continue;
        const prev = out[out.length - 1]; if (prev && prev.n === a.name && e.when * 1000 - prev.w < 300e3) out.pop();   // a door moved back and forth is one line
        out.push({ w: e.when * 1000, n: a.name, s: bell ? "Rang" : e.state === "on" ? "Opened" : e.state === "off" ? "Closed" : e.state === "open" ? "Opened" : cap(e.state), b: bell });
      }
      this._rows = out.reverse().slice(0, 7);
    } catch (e) { this._rows = []; console.debug("wall-security-card: no activity", e); }
    this._update();
  }
  html({ doors, wet, off, n, log }) {
    const look = doors.filter((d) => d.warn), day = new Date().toDateString(), lang = this._h.locale?.language || "en";
    const when = (w) => { const d = new Date(w); return (d.toDateString() === day ? "" : d.toLocaleDateString(lang, { weekday: "short" }) + " ") + d.toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit" }); };
    return `<style>${BTN}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}ha-card{padding:16px}.sum{display:flex;align-items:center;gap:14px;margin-bottom:12px}
.d{display:flex;align-items:center;gap:12px;min-height:80px;padding:12px}.d .x{flex:1;min-width:0}.d b{display:block;font-size:18px;line-height:1.2}small{display:block;font-size:15px}.warn .ic{background:#E9A23B;color:#2b1a00}.ok{background:#3E8E5F;color:#fff}.wet .ic{background:#D2442F;color:#fff}
.arm{background:#D2442F!important;color:#fff}.two{display:grid;grid-template-columns:1fr 2fr;align-items:start;gap:12px;margin-top:12px}.r{display:flex;gap:12px;padding:7px 2px;font-size:17px}.r time{color:var(--wt-muted,var(--secondary-text-color));width:104px;flex:none}.r b{flex:1}.h{margin-bottom:8px}@media(max-width:1100px){.two{grid-template-columns:1fr}}</style>
<ha-card class="sum ${look.length ? "warn" : ""}"><span class="ic ${look.length ? "" : "ok"}"><ha-icon icon="${look.length ? "mdi:shield-alert-outline" : "mdi:shield-check"}"></ha-icon></span><div><h2>${look.length ? `${look.length} open or unlocked` : "All locked and closed"}</h2>${look.length ? `<small>${esc(look.map((d) => d.name).join(", "))}</small>` : ""}</div></ha-card>
<div class="g">${doors.map((d) => `<ha-card class="d ${d.warn ? "warn" : ""}"><span class="ic"><ha-icon icon="${esc(d.open ? (d.icon.includes("window-closed") ? d.icon.replace("closed", "open") : `${d.icon}-open`) : d.icon)}"></ha-icon></span><div class="x"><b>${esc(d.name)}</b><small>${esc(d.text)}</small></div>${d.has ? `<button class="btn ${d.arm ? "arm" : ""}" data-i="${d.i}" data-v="${d.verb || ""}" ${d.verb && !d.hold ? "" : "disabled"}>${d.arm ? `${d.verb}?` : d.verb || "…"}</button>` : ""}</ha-card>`).join("")}</div>
<div class="two"><ha-card class="${wet.length ? "wet" : ""}"><div class="h"><ha-icon icon="mdi:water"></ha-icon>Water leaks</div><div style="display:flex;gap:14px;align-items:center"><span class="ic ${wet.length ? "" : "ok"}"><ha-icon icon="${wet.length ? "mdi:water-alert" : "mdi:check"}"></ha-icon></span><div><b style="font-size:19px">${wet.length ? "Water found" : off.length === n ? "Sensors offline" : "All dry"}</b><small>${esc(wet.length ? wet.join(", ") : off.length ? `Offline: ${off.join(", ")}` : `${n} sensors`)}</small></div></div></ha-card>
<ha-card><div class="h"><ha-icon icon="mdi:history"></ha-icon>Recent activity</div>${log ? log.map((r) => `<div class="r"><time>${esc(when(r.w))}</time><b>${esc(r.n)}</b><span>${esc(r.s)}</span></div>`).join("") || "<small>Nothing since yesterday</small>" : "<small>Loading…</small>"}</ha-card></div>`;
  }
  bind() {
    this.shadowRoot.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => {
      const { i, v } = b.dataset, door = this._c.doors[i], key = `${i}/${v}`; if (!DO[v]) return;
      clearTimeout(this._at);
      if (this._arm !== key) { this._arm = key; this._at = setTimeout(() => { this._arm = null; this._update(); }, 4000); }    // every move needs a second tap
      else { this._arm = null; const [d, s] = DO[v]; this._h.callService(d, s, { entity_id: d === "lock" ? door.lock : door.cover }); setTimeout(() => this._log(), 8000); }
      this._update();
    }));
  }
}

/* ---------- Weather ---------- */
const WMO = (c, day = 1) => {
  if (c == null) return ["cloudy", "No data"];
  if (c === 0) return [day ? "sunny" : "night", day ? "Sunny" : "Clear"];
  if (c <= 2) return [day ? "partly-cloudy" : "night-partly-cloudy", c === 1 ? "Mostly clear" : "Partly cloudy"];
  if (c === 3) return ["cloudy", "Cloudy"]; if (c <= 48) return ["fog", "Fog"]; if (c <= 57) return ["partly-rainy", "Drizzle"];
  if (c <= 65) return [c === 65 ? "pouring" : "rainy", c === 65 ? "Heavy rain" : "Rain"]; if (c <= 67) return ["snowy-rainy", "Freezing rain"];
  if (c <= 77) return ["snowy", "Snow"]; if (c <= 82) return ["pouring", "Showers"]; if (c <= 86) return ["snowy", "Snow showers"]; return ["lightning-rainy", "Thunderstorms"];
};
const UVW = (u) => (u < 3 ? "Low" : u < 6 ? "Moderate" : u < 8 ? "High" : u < 11 ? "Very high" : "Extreme");
const AQW = (a) => (a <= 50 ? "Good" : a <= 100 ? "Moderate" : a <= 150 ? "Poor for sensitive people" : a <= 200 ? "Unhealthy" : "Very unhealthy");
const hhmm = (iso, lang, o = { hour: "numeric", minute: "2-digit" }) => new Date(iso).toLocaleTimeString(lang, o);
const path = (v, x, y) => { let d = "", pen = 0; v.forEach((n, i) => { if (n == null) { pen = 0; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(n).toFixed(1)}`; pen = 1; }); return d; };
class Weather extends Base {
  connectedCallback() { this._t = setInterval(() => this._load(), 15 * 60e3); this._load(); }
  disconnectedCallback() { clearInterval(this._t); }
  set hass(h) { const first = !this._h; this._h = h; if (first) this._load(); }
  data() { return { at: this._at || 0, err: this._err || null }; }
  async _load() {
    if (!this._h || !this._c || !this.isConnected) return;
    const { latitude, longitude, unit_system: u } = this._h.config, la = latitude.toFixed(1), lo = longitude.toFixed(1), f = u.temperature === "°F";   // about 10 km: no exact address leaves the house
    const get = async (url) => { const r = await fetch(url, { referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(r.status); return r.json(); };
    const at = `latitude=${la}&longitude=${lo}&timezone=auto`;
    this._update();
    try {
      this._d = await get(`https://api.open-meteo.com/v1/forecast?${at}&forecast_days=16&past_days=14${f ? "&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch" : ""}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,weather_code,is_day&hourly=temperature_2m,precipitation_probability,uv_index,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max,sunrise,sunset`);
      this._u = f ? { wind: "mph", rain: "in" } : { wind: "km/h", rain: "mm" }; this._at = Date.now(); this._err = null;
    } catch (e) { this._err = this._d ? null : "The forecast could not load. It tries again every 15 minutes."; }
    this._update();
    get(`https://air-quality-api.open-meteo.com/v1/air-quality?${at}&current=us_aqi`).then((a) => { this._aqi = a.current.us_aqi; this._at++; this._update(); }).catch(() => {});
    if (this._c.radar !== false) (this._st ? Promise.resolve() : get(`https://api.weather.gov/points/${la},${lo}`).then((p) => { this._st = p.properties.radarStation; }))
      .then(() => { if (this._st) { this._radar = `https://radar.weather.gov/ridge/standard/${encodeURIComponent(this._st)}_loop.gif?${Math.floor(Date.now() / 600e3)}`; this._at++; this._update(); } }).catch(() => {});
  }
  html({ err }) {
    if (!this._d) return `<ha-card style="padding:30px;font-size:20px">${esc(err || "Loading the forecast…")}</ha-card>`;
    const { current: c, hourly: h, daily: y } = this._d, lang = this._h.locale?.language || "en", now = h.time.findIndex((t) => t.slice(0, 13) === c.time.slice(0, 13)), td = y.time.indexOf(c.time.slice(0, 10)), N = 48;
    const H = (k) => h[k].slice(now, now + N), T = H("temperature_2m"), R = H("precipitation_probability"), U = H("uv_index"), times = H("time"); this._hr = { times, T, R, U };
    const uvDay = h.time.map((t, i) => [t, h.uv_index[i]]).filter(([t]) => t.startsWith(y.time[td])), peak = uvDay.reduce((a, b) => (b[1] > a[1] ? b : a)), strong = uvDay.filter(([, v]) => v >= 3);
    const hr = (t) => hhmm(t, lang, { hour: "numeric" });
    const uvNote = strong.length ? `3 or more from ${hr(strong[0][0])} to ${hr(h.time[h.time.indexOf(strong[strong.length - 1][0]) + 1])}` : "Low all day";
    const [ic, word] = WMO(c.weather_code, c.is_day), W = 1000, X = (i) => 10 + (i * (W - 20)) / (N - 1), ticks = times.map((t, i) => [t, i]).filter(([t]) => +t.slice(11, 13) % 6 === 0);
    const grid = (ht) => ticks.map(([t, i]) => `<line x1="${X(i)}" x2="${X(i)}" y1="0" y2="${ht}" class="${t.slice(11, 13) === "00" ? "mid" : "gr"}"/>`).join("");
    const tMin = Math.min(...T.filter((v) => v != null)), tMax = Math.max(...T.filter((v) => v != null)), Yt = (v) => 128 - ((v - tMin) / (tMax - tMin || 1)) * 104, iMax = T.indexOf(tMax), iMin = T.indexOf(tMin);
    const bars = (v, max, ht, cls) => v.map((n, i) => (n > 0 ? `<rect class="${cls}" x="${X(i) - 7}" width="14" rx="4" y="${ht - Math.max(3, (Math.min(n, max) / max) * ht)}" height="${Math.max(3, (Math.min(n, max) / max) * ht)}"/>` : "")).join("");
    const lab = (i, v, dy) => `<text x="${Math.min(W - 40, Math.max(26, X(i)))}" y="${Yt(v) + dy}" text-anchor="middle">${Math.round(v)}°</text>`;
    const ok = y.time.map((t, i) => i).filter((i) => y.temperature_2m_max[i] != null), hi = y.temperature_2m_max, lo = y.temperature_2m_min, next = ok.filter((i) => i >= td), aMin = Math.min(...next.map((i) => lo[i])), aMax = Math.max(...next.map((i) => hi[i])), pc = (v) => ((v - aMin) / (aMax - aMin || 1)) * 100;
    const M = ok.length, Xd = (k) => 14 + (k * (W - 28)) / (M - 1), bMin = Math.min(...ok.map((i) => lo[i])), bMax = Math.max(...ok.map((i) => hi[i])), Yd = (v) => 208 - ((v - bMin) / (bMax - bMin || 1)) * 180, k0 = ok.indexOf(td), rMax = Math.max(this._u.rain === "in" ? 0.5 : 12, ...ok.map((i) => y.precipitation_sum[i] || 0)); this._dy = { ok, y };
    const avg = (a) => a.reduce((p, q) => p + q, 0) / a.length, past = avg(ok.filter((i) => i < td && i >= td - 7).map((i) => hi[i])), soon = avg(ok.filter((i) => i >= td && i < td + 7).map((i) => hi[i])), diff = Math.round(soon - past), rain = ok.filter((i) => i >= td && i < td + 7).reduce((s, i) => s + (y.precipitation_sum[i] || 0), 0);
    const dn = (i) => (i === td ? "Today" : new Date(y.time[i] + "T12:00").toLocaleDateString(lang, { weekday: "short", day: "numeric" })), stat = (i, n, v, s) => `<div class="st"><small><ha-icon icon="mdi:${i}"></ha-icon>${n}</small><b>${v}</b><small>${esc(s)}</small></div>`;
    return `<style>${BTN}:host{--hi:var(--wt-warm,#C8501A);--lo:var(--wt-cool,#2F6FB0)}#w{display:grid;grid-template-columns:minmax(330px,25fr) 50fr minmax(330px,25fr);gap:16px;padding:16px;height:calc(100vh - var(--header-height,56px));min-height:860px;grid-template-rows:minmax(0,1fr);align-items:stretch}.c{display:flex;flex-direction:column;gap:16px;min-width:0}ha-card{padding:18px}
.now{display:flex;align-items:center;gap:18px}.now ha-icon{--mdc-icon-size:84px;color:#E9A23B}.now b{font-size:72px;line-height:1;font-weight:var(--wt-weight,700)}.now div{font-size:22px;font-weight:700}small{font-size:16px}
.ss{display:grid;grid-template-columns:1fr 1fr;gap:10px}.st{padding:13px;border-radius:var(--wt-row-radius,14px);background:var(--wt-column,transparent);min-width:0}.st small{display:flex;gap:6px;align-items:center;--mdc-icon-size:18px}.st b{display:block;font-size:26px;margin:3px 0}
.rad{padding:0;overflow:hidden;flex:1;display:flex;flex-direction:column;min-height:230px}.rad .h{padding:14px 18px 10px}.rad img{width:100%;height:0;flex:1;min-height:170px;object-fit:cover;object-position:50% 45%}
.top{display:flex;justify-content:space-between;align-items:baseline;gap:14px;margin-bottom:6px}.read{font-size:17px;font-weight:700;text-align:right}svg{display:block;width:100%;overflow:visible;touch-action:pan-y}.gr,.mid{stroke:var(--wt-track,#8884);stroke-width:1;vector-effect:non-scaling-stroke}.mid{stroke:var(--wt-muted,#888);stroke-dasharray:3 4}
text{fill:var(--wt-text,currentColor);font:700 17px var(--wt-font,inherit)}.hi,.lo,.tp{fill:none;stroke-width:2.5;vector-effect:non-scaling-stroke;stroke-linejoin:round}.hi,.tp{stroke:var(--hi)}.lo{stroke:var(--lo)}.rn{fill:var(--lo)}.uv{fill:#C98A1B}.cur{stroke:var(--wt-text,currentColor);stroke-width:1.5;vector-effect:non-scaling-stroke;visibility:hidden}
.lb{font-size:15px;font-weight:700;color:var(--wt-muted,var(--secondary-text-color));margin:10px 0 4px}.ax{position:relative;height:22px;font-size:14px;font-weight:600;color:var(--wt-muted,var(--secondary-text-color))}.ax span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.key{display:flex;gap:16px;font-size:15px;font-weight:700}.key span{display:flex;gap:6px;align-items:center}.key i{width:16px;height:4px;border-radius:3px}
.mid2 ha-card{display:flex;flex-direction:column;justify-content:space-between}.dd{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:space-between}.dy{display:grid;grid-template-columns:74px 30px 48px 38px 1fr 38px;align-items:center;gap:8px;font-size:17px;font-weight:700;padding:5px 0}.dy ha-icon{--mdc-icon-size:26px}.dy em{font-style:normal;font-size:15px;color:var(--wt-muted)}.dy u{height:8px;border-radius:9px;background:var(--wt-track,#8883);position:relative}.dy s{position:absolute;top:0;bottom:0;border-radius:9px;background:linear-gradient(90deg,var(--lo),var(--hi));background-size:var(--z) 100%;background-position:var(--p) 0}.dy .l{text-align:right;color:var(--wt-muted)}
@media(max-width:1250px){#w{grid-template-columns:1fr 1fr;grid-template-rows:none;height:auto}.c:last-child{grid-column:1/-1}}@media(max-width:800px){#w{grid-template-columns:1fr}.c:last-child{grid-column:auto}}</style>
<div id="w" class="plain"><div class="c"><ha-card><div class="now"><ha-icon icon="mdi:weather-${ic}"></ha-icon><b>${Math.round(c.temperature_2m)}°</b><div>${word}<br><small>Feels like ${Math.round(c.apparent_temperature)}°</small></div></div></ha-card>
<ha-card><div class="ss">${stat("white-balance-sunny", "UV peak today", `${Math.round(peak[1])} <small style="display:inline">${UVW(peak[1])}</small>`, uvNote)}${stat("air-filter", "Air quality", this._aqi ?? "–", this._aqi != null ? AQW(this._aqi) : "Not available")}
${stat("weather-windy", "Wind", `${Math.round(c.wind_speed_10m)} <small style="display:inline">${this._u.wind}</small>`, `Gusts ${Math.round(c.wind_gusts_10m)}`)}${stat("water-percent", "Humidity", `${c.relative_humidity_2m}%`, c.relative_humidity_2m < 30 ? "Dry" : c.relative_humidity_2m > 65 ? "Humid" : "Comfortable")}
${stat("weather-sunset-up", "Sunrise", hhmm(y.sunrise[td], lang), "")}${stat("weather-sunset-down", "Sunset", hhmm(y.sunset[td], lang), "")}</div></ha-card>
${this._radar ? `<ha-card class="rad"><div class="h"><ha-icon icon="mdi:radar"></ha-icon>Rain radar</div><img src="${esc(this._radar)}" alt="Rain radar for the area"></ha-card>` : ""}</div>
<div class="c mid2"><ha-card id="hours"><div class="top"><h2>Next 48 hours</h2><div class="read" id="hread"></div></div>
<div class="lb">Temperature</div><svg viewBox="0 0 ${W} 150" role="img" aria-label="Temperature for the next 48 hours, ${Math.round(tMin)} to ${Math.round(tMax)} degrees">${grid(150)}<path class="tp" d="${path(T, X, Yt)}"/>${lab(iMax, tMax, -9)}${lab(iMin, tMin, 21)}<line class="cur" y1="0" y2="150"/></svg>
<div class="lb">Chance of rain${Math.max(...R) < 5 ? ": none expected" : `, up to ${Math.max(...R)}%`}</div><svg viewBox="0 0 ${W} 60" preserveAspectRatio="none" style="height:56px" role="img" aria-label="Chance of rain by hour">${grid(60)}<line class="gr" x1="0" x2="${W}" y1="60" y2="60"/>${bars(R, 100, 60, "rn")}<line class="cur" y1="0" y2="60"/></svg>
<div class="lb">UV index, up to ${Math.round(Math.max(...U))}</div><svg viewBox="0 0 ${W} 60" preserveAspectRatio="none" style="height:56px" role="img" aria-label="UV index by hour">${grid(60)}<line class="gr" x1="0" x2="${W}" y1="60" y2="60"/>${bars(U.map((v) => (v >= 0.5 ? v : 0)), 11, 60, "uv")}<line class="cur" y1="0" y2="60"/></svg>
<div class="ax">${ticks.filter(([, i]) => i > 0 && i < N - 1).map(([t, i]) => `<span style="left:${X(i) / 10}%">${t.slice(11, 13) === "00" ? new Date(t).toLocaleDateString(lang, { weekday: "short" }) : hr(t)}</span>`).join("")}</div></ha-card>
<ha-card id="days" style="flex:1"><div class="top"><h2>Trends</h2><div class="read" id="dread"></div></div><div class="top"><small>${diff === 0 ? "Next week's highs match last week's" : `Next week's highs run ${Math.abs(diff)}° ${diff > 0 ? "warmer" : "cooler"} than last week's`}. ${rain < (this._u.rain === "in" ? 0.05 : 1) ? "No rain to speak of" : `About ${rain.toFixed(this._u.rain === "in" ? 1 : 0)} ${this._u.rain} of rain`} in the next 7 days.</small><div class="key"><span><i style="background:var(--hi)"></i>High</span><span><i style="background:var(--lo)"></i>Low</span></div></div>
<svg viewBox="0 0 ${W} 236" role="img" aria-label="Daily highs and lows, two weeks back and two weeks ahead"><rect x="0" y="0" width="${Xd(k0)}" height="236" fill="var(--wt-track,#8882)" opacity=".45" rx="6"/><line class="mid" x1="${Xd(k0)}" x2="${Xd(k0)}" y1="0" y2="236"/><path class="hi" d="${path(ok.map((i) => hi[i]), Xd, Yd)}"/><path class="lo" d="${path(ok.map((i) => lo[i]), Xd, Yd)}"/>${[[hi, bMax, -9], [lo, bMin, 22]].map(([a, v, dy]) => { const k = ok.findIndex((i) => a[i] === v); return `<text x="${Math.min(W - 40, Math.max(26, Xd(k)))}" y="${Yd(v) + dy}" text-anchor="middle">${Math.round(v)}°</text>`; }).join("")}<line class="cur" y1="0" y2="236"/></svg>
<div class="lb">Rain per day${Math.max(...ok.map((i) => y.precipitation_sum[i] || 0)) ? "" : ": none"}</div><svg viewBox="0 0 ${W} 50" preserveAspectRatio="none" style="height:46px" role="img" aria-label="Rain per day"><line class="gr" x1="0" x2="${W}" y1="50" y2="50"/>${ok.map((i, k) => { const v = y.precipitation_sum[i] || 0, ht = v ? Math.max(3, (v / rMax) * 50) : 0; return ht ? `<rect class="rn" x="${Xd(k) - 10}" width="20" rx="4" y="${50 - ht}" height="${ht}"/>` : ""; }).join("")}<line class="cur" y1="0" y2="50"/></svg>
<div class="ax">${ok.map((i, k) => [i, k]).filter(([i, k]) => (i - td) % 7 === 0 && k > 0 && k < M - 1).map(([i, k]) => `<span style="left:${Xd(k) / 10}%">${i === td ? "Today" : new Date(y.time[i] + "T12:00").toLocaleDateString(lang, { month: "short", day: "numeric" })}</span>`).join("")}</div></ha-card></div>
<div class="c"><ha-card style="flex:1;display:flex;flex-direction:column"><div class="top"><h2>${next.length} days ahead</h2></div><div class="dd">${next.map((i) => { const w = pc(hi[i]) - pc(lo[i]), p = y.precipitation_probability_max[i]; return `<div class="dy"><span>${esc(dn(i))}</span><ha-icon icon="mdi:weather-${WMO(y.weather_code[i])[0]}" title="${WMO(y.weather_code[i])[1]}"></ha-icon><em>${p >= 10 ? p + "%" : ""}</em><span class="l">${Math.round(lo[i])}°</span><u><s style="left:${pc(lo[i])}%;width:${Math.max(w, 3)}%;--z:${10000 / Math.max(w, 3)}%;--p:${w >= 99 ? 0 : (pc(lo[i]) / (100 - w)) * 100}%"></s></u><span>${Math.round(hi[i])}°</span></div>`; }).join("")}</div><small>Days beyond about 7 are a rough guide. Data: Open-Meteo${this._radar ? ", US National Weather Service" : ""}.</small></ha-card></div></div>`;
  }
  bind() {
    if (!this._d || !this.shadowRoot.querySelector("#hours")) return;
    const lang = this._h.locale?.language || "en", scrub = (card, out, n, x0, idle, text) => {
      const c = this.shadowRoot.querySelector(card), o = this.shadowRoot.querySelector(out), svg = c.querySelector("svg"); o.textContent = idle;
      const move = (e) => { const r = svg.getBoundingClientRect(), k = Math.max(0, Math.min(n - 1, Math.round((((e.clientX - r.left) / r.width) * 1000 - x0) / ((1000 - 2 * x0) / (n - 1))))), x = x0 + (k * (1000 - 2 * x0)) / (n - 1); c.querySelectorAll(".cur").forEach((l) => { l.setAttribute("x1", x); l.setAttribute("x2", x); l.style.visibility = "visible"; }); o.textContent = text(k); };
      const end = () => { c.querySelectorAll(".cur").forEach((l) => (l.style.visibility = "hidden")); o.textContent = idle; };
      c.addEventListener("pointermove", move); c.addEventListener("pointerdown", move); c.addEventListener("pointerleave", end);
    }, { times, T, R, U } = this._hr, { ok, y } = this._dy;
    scrub("#hours", "#hread", times.length, 10, "Touch the chart for details", (k) => `${new Date(times[k]).toLocaleString(lang, { weekday: "short", hour: "numeric" })}: ${Math.round(T[k])}°, rain ${R[k] ?? 0}%, UV ${Math.round(U[k] ?? 0)}`);
    scrub("#days", "#dread", ok.length, 14, "Two weeks back, two ahead", (k) => { const i = ok[k]; return `${new Date(y.time[i] + "T12:00").toLocaleDateString(lang, { weekday: "short", month: "short", day: "numeric" })}: ${Math.round(y.temperature_2m_max[i])}° / ${Math.round(y.temperature_2m_min[i])}°, rain ${(y.precipitation_sum[i] || 0).toFixed(2)} ${this._u.rain}`; });
  }
}

/* ---------- Music (Music Assistant) ---------- */
const TABS = [["fav", "Favourites", "heart"], ["playlist", "Playlists", "playlist-music"], ["artist", "Artists", "account-music"], ["album", "Albums", "album"], ["radio", "Radio", "radio"]];
const LISTS = ["playlist", "album", "artist"];
const KIND = { track: "music-note", playlist: "playlist-music", artist: "account-music", album: "album", radio: "radio" };
class Music extends Base {
  constructor() { super(); this._tab = "fav"; this._items = null; this._q = ""; }
  connectedCallback() { this._t = setInterval(() => this._progress(), 1000); this._qt = setInterval(() => this._queue(), 20000); this._queue(); }
  disconnectedCallback() { clearInterval(this._t); clearInterval(this._qt); clearTimeout(this._st); }
  set hass(h) { this._h = h; if (!this._c) return; if (!this._built) this._build(); this._sync(); }
  _s(e) { return this._h.states[e]; }
  _live(e) { return this._s(e) && !["unavailable", "unknown"].includes(this._s(e).state); }
  _call(d, s, data) { return this._h.callService(d, s, data).catch((e) => this._toast(e.message || "That didn't work")); }
  async _mass(service, data, target) { const r = await this._h.connection.sendMessagePromise({ type: "call_service", domain: "music_assistant", service, service_data: data, ...(target ? { target } : {}), return_response: true }); return r.response; }
  _toast(t) { const o = this.$("#toast"); o.textContent = t; o.style.opacity = 1; clearTimeout(this._tt); this._tt = setTimeout(() => (o.style.opacity = 0), 3500); }
  $(q) { return this.shadowRoot.querySelector(q); }
  _room() { return this._c.rooms.find((r) => r.entity === this._sel) || this._c.rooms[0]; }
  _build() {
    this._built = true; const R = this._c.rooms; this._sel = (R.find((r) => this._s(r.entity)?.state === "playing") || R.find((r) => this._live(r.entity)) || R[0]).entity;
    this.shadowRoot.innerHTML = `<style>${CSS}${BTN}#m{position:relative;display:grid;grid-template-columns:minmax(350px,28fr) 47fr minmax(320px,25fr);gap:16px;padding:16px;height:calc(100vh - var(--header-height,56px));min-height:640px}.c{display:flex;flex-direction:column;gap:16px;min-width:0;min-height:0}ha-card{padding:18px}
#now{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:0;gap:9px}#art{width:min(100%,23vh);aspect-ratio:1;border-radius:22px;background:var(--wt-track,#8883) center/cover;display:grid;place-items:center;--mdc-icon-size:90px;color:var(--wt-muted)}#ti{font-size:23px;font-weight:var(--wt-weight,700);line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}#ar{font-size:17px}
#pb{width:100%;height:7px;border-radius:9px;background:var(--wt-track,#8883);overflow:hidden}#pb i{display:block;height:100%;width:0;background:var(--wt-accent,var(--primary-color));border-radius:9px}#tm{display:flex;justify-content:space-between;width:100%;font-size:14px}
.ctl{display:flex;align-items:center;gap:12px}.ctl .btn{width:58px;height:58px;padding:0;border-radius:50%;--mdc-icon-size:28px}.ctl #play{width:68px;height:68px;--mdc-icon-size:38px}.btn.on{background:var(--wt-accent,var(--primary-color));color:var(--wt-solid,#fff)}
.v{display:flex;align-items:center;gap:10px;width:100%;color:var(--wt-muted)}input[type=range]{flex:1;min-width:0;height:44px;margin:0;accent-color:var(--wt-accent,var(--primary-color));touch-action:pan-y}
#tabs{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}#tabs .btn{font-size:16px;padding:0 15px}#q{width:100%;height:54px;padding:0 20px;border:0;border-radius:27px;background:var(--wt-column,var(--secondary-background-color));color:inherit;font:600 19px var(--wt-font,inherit)}#q:focus-visible{outline:3px solid var(--wt-accent,var(--primary-color))}
#lib{flex:1;display:flex;flex-direction:column;min-height:0}#grid{flex:1;overflow-y:auto;padding:4px;display:grid;grid-template-columns:repeat(auto-fill,minmax(146px,1fr));gap:12px;align-content:start}.it{padding:8px;border-radius:18px;background:var(--wt-column,transparent);text-align:left;min-width:0}.it.on{outline:3px solid var(--wt-accent,var(--primary-color))}.it .a{aspect-ratio:1;border-radius:12px;background:var(--wt-track,#8883);display:grid;place-items:center;overflow:hidden;--mdc-icon-size:46px;color:var(--wt-muted);margin-bottom:8px}.it img{width:100%;height:100%;object-fit:cover}.it b,.it small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.it b{font-size:16px}.it small{font-size:14px}
#grid.list{display:block}.hd{display:flex;align-items:center;gap:14px;padding:4px 4px 12px}.hd .a{width:92px;height:92px;flex:none;border-radius:14px;background:var(--wt-track,#8883);display:grid;place-items:center;overflow:hidden;--mdc-icon-size:40px;color:var(--wt-muted)}.hd img{width:100%;height:100%;object-fit:cover}.hd div:last-child{min-width:0}.hd b{font-size:23px;display:block}.hd small{font-size:16px}
.tr{display:flex;align-items:center;gap:12px;width:100%;min-height:54px;padding:5px 10px;background:none;text-align:left;border-radius:14px;border-bottom:1px solid var(--wt-track,#8883)}.tr.on{background:var(--wt-today,var(--secondary-background-color));outline:3px solid var(--wt-accent,var(--primary-color));outline-offset:-3px}.tr i{width:30px;flex:none;text-align:right;font-style:normal;color:var(--wt-muted);font-size:16px}.tr span{flex:1;min-width:0}.tr b,.tr small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tr b{font-size:17px}.tr small{font-size:14px}.tr em{font-style:normal;font-size:15px;color:var(--wt-muted)}
#act{display:none;align-items:center;gap:10px;margin-top:12px;padding:12px;border-radius:22px;background:var(--wt-today,var(--secondary-background-color))}#act{flex-wrap:wrap}#act b{flex:1 1 100%;min-width:0;font-size:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#act .btn{flex:1 1 auto;padding:0 14px;font-size:16px}
#rooms{overflow-y:auto;flex:1;min-height:0}.rm{padding:8px 10px;border-radius:var(--wt-row-radius,16px);margin-bottom:6px}.rm.sel{background:var(--wt-today,var(--secondary-background-color))}.rm.na{opacity:.45}.rm .l{display:flex;align-items:center;gap:11px}.rm .go{flex:1;min-width:0;background:none;text-align:left;display:flex;align-items:center;gap:11px;padding:0;min-height:48px}.rm .go div{min-width:0}.rm b{font-size:18px;display:block}.rm small{display:block;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rm .btn{padding:0 12px}.rm input{height:36px}.pl .ic{background:var(--wt-accent,var(--primary-color));color:var(--wt-solid,#fff)}
#queue{flex:1;min-height:150px;display:flex;flex-direction:column;padding:16px 12px}#ql{flex:1;overflow-y:auto;min-height:0;position:relative}#queue .h{justify-content:space-between;padding:0 6px 8px}#queue .h span{display:flex;gap:9px}#auto{min-height:40px;font-size:14px;padding:0 12px}
.qi{border-radius:14px;border-bottom:1px solid var(--wt-track,#8883);background:var(--wt-q,transparent)}.qi .l{display:flex;align-items:center;gap:8px;min-height:54px}.qi .g{flex:1;min-width:0;background:none;text-align:left;padding:5px 0 5px 8px}.qi b,.qi small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qi b{font-size:16px}.qi small{font-size:13.5px}.qi .dr{width:48px;height:50px;flex:none;display:grid;place-items:center;cursor:grab;touch-action:none;color:var(--wt-muted)}.qi .lk{width:48px;display:grid;place-items:center;color:var(--wt-muted);--mdc-icon-size:18px}.qi.on{background:var(--wt-today,var(--secondary-background-color))}.qi.mv{position:relative;z-index:2;background:var(--wt-solid,#333);box-shadow:0 8px 24px rgba(0,0,0,.35)}.qa{display:flex;flex-wrap:wrap;gap:7px;padding:2px 8px 10px}.qa .btn{font-size:14px;min-height:46px;padding:0 11px;flex:1 1 auto}.msg{grid-column:1/-1;padding:24px;text-align:center;font-size:18px;color:var(--wt-muted)}
#toast{position:absolute;bottom:30px;left:50%;transform:translateX(-50%);padding:14px 24px;border-radius:26px;background:var(--wt-button,#222);color:var(--wt-button-text,#fff);font-weight:700;opacity:0;transition:opacity .3s;pointer-events:none;z-index:3}@media(max-width:1000px){#m{grid-template-columns:1fr;height:auto}#grid{max-height:520px}#queue{height:460px;flex:none}}</style>
<div id="m" class="plain"><div class="c"><ha-card id="now"><div class="h" id="rn"></div><div id="art"></div><div><div id="ti"></div><small id="ar"></small></div><div id="pb"><i></i></div><small id="tm"><span></span><span></span></small><div class="ctl"><button class="btn" id="shuf" aria-label="Shuffle"><ha-icon icon="mdi:shuffle-variant"></ha-icon></button><button class="btn" id="prev" aria-label="Previous"><ha-icon icon="mdi:skip-previous"></ha-icon></button><button class="btn main" id="play" aria-label="Play or pause"><ha-icon icon="mdi:play"></ha-icon></button><button class="btn" id="next" aria-label="Next"><ha-icon icon="mdi:skip-next"></ha-icon></button><button class="btn" id="stop" aria-label="Stop"><ha-icon icon="mdi:stop"></ha-icon></button></div></ha-card><ha-card id="queue"><div class="h"><span><ha-icon icon="mdi:playlist-music"></ha-icon><span id="qh">Up next</span></span><button class="btn" id="auto" aria-pressed="false">Autoplay</button></div><div id="ql"></div></ha-card></div>
<div class="c"><ha-card id="lib"><input id="q" type="search" placeholder="Search songs, artists, albums or playlists" aria-label="Search music" enterkeyhint="search"><div id="tabs"></div><div id="grid"></div><div id="act"><b></b><span id="ab" style="display:contents"></span></div></ha-card></div>
<div class="c"><ha-card id="rooms"><div class="h" style="justify-content:space-between;margin-bottom:8px"><span style="display:flex;gap:9px"><ha-icon icon="mdi:speaker-multiple"></ha-icon>Rooms</span><button class="btn" id="all">Stop all</button></div><div id="rl"></div></ha-card></div><div id="toast" role="status"></div></div>`;
    const P = (s, d = {}) => this._call("media_player", s, { entity_id: this._sel, ...d }), $ = (q) => this.$(q);
    $("#play").onclick = () => P("media_play_pause"); $("#next").onclick = () => P("media_next_track"); $("#prev").onclick = () => P("media_previous_track"); $("#stop").onclick = () => P("media_stop");
    $("#shuf").onclick = () => P("shuffle_set", { shuffle: !this._s(this._sel)?.attributes.shuffle });
    $("#all").onclick = () => R.filter((r) => this._s(r.entity)?.state === "playing").forEach((r) => this._call("media_player", "media_stop", { entity_id: r.entity }));
    $("#q").oninput = (e) => { clearTimeout(this._st); this._q = e.target.value.trim(); this._open = null; this._st = setTimeout(() => this._browse(), 600); };
    $("#act").onclick = (e) => { const a = e.target.closest("[data-a]")?.dataset.a; if (a) this._playPick(a); };
    $("#tabs").onclick = (e) => { const t = e.target.closest("[data-t]")?.dataset.t; if (t) { this._tab = t; this._open = null; this._q = $("#q").value = ""; this._browse(); } };
    $("#grid").onclick = (e) => { const i = e.target.closest("[data-n]")?.dataset.n; if (i != null) { const m = (this._open?.rows || this._items)[i]; if (!this._open && LISTS.includes(m.media_type)) this._show(m); else { this._pick = this._pick === m ? null : m; this._grid(); } } if (e.target.closest("#back")) { this._open = this._pick = null; this._grid(); this.$("#grid").scrollTop = this._top || 0; } };
    $("#auto").onclick = () => this._edit({ action: "autoplay", on: !this._auto });
    $("#ql").onclick = (e) => { const b = e.target.closest("[data-q]"), g = e.target.closest("[data-o]"); if (b) { const id = this._qsel; this._qsel = null; this._edit({ action: b.dataset.q, item_id: id }); } else if (g) { this._qsel = this._qsel === g.dataset.o ? null : g.dataset.o; this._drawQ(); } };
    this._wireDrag();
    $("#rl").onclick = (e) => { const g = e.target.closest("[data-g]")?.dataset.g, s = e.target.closest("[data-s]")?.dataset.s; if (g) this._group(g); else if (s) { this._sel = s; this._qsel = null; this._qq = null; this._rk = this._nk = null; this._sync(); this._queue(); this._act2(); } };
    $("#rl").addEventListener("input", (e) => { if (e.target.dataset.v) this._drag = Date.now(); });
    $("#rl").addEventListener("change", (e) => { const v = e.target.dataset.v; if (v) { this._drag = Date.now(); this._call("media_player", "volume_set", { entity_id: v, volume_level: e.target.value / 100 }); } });
    this._browse(); this._queue();
  }
  _group(e) {
    const lead = this._s(this._sel)?.attributes.group_members || [];
    lead.includes(e) ? this._call("media_player", "unjoin", { entity_id: e }) : this._call("media_player", "join", { entity_id: this._sel, group_members: [e] });
  }
  _sync() {
    const s = this._s(this._sel), a = s?.attributes || {}, room = this._room(), on = s?.state === "playing", $ = (q) => this.$(q);
    const nk = JSON.stringify([this._sel, s?.state, a.media_title, a.media_artist, a.entity_picture, a.shuffle]);
    if (nk !== this._nk) {
      const song = a.media_title !== this._song; this._song = a.media_title; this._nk = nk;
      const idle = !["playing", "paused"].includes(s?.state);
      $("#rn").innerHTML = `<ha-icon icon="${esc(room.icon)}"></ha-icon>${esc(room.name)}`; $("#ti").textContent = idle ? "Nothing playing" : a.media_title || "Playing"; $("#ar").textContent = idle ? "Pick something to play" : a.media_artist || "";
      const art = $("#art"), pic = !idle && a.entity_picture; art.style.backgroundImage = pic ? `url("${CSS_url(this._h.hassUrl ? this._h.hassUrl(pic) : pic)}")` : ""; art.innerHTML = pic ? "" : '<ha-icon icon="mdi:music"></ha-icon>';
      $("#play").innerHTML = `<ha-icon icon="mdi:${on ? "pause" : "play"}"></ha-icon>`; $("#shuf").classList.toggle("on", !!a.shuffle);
      if (song) setTimeout(() => this._queue(), 1500);
    }
    const lead = a.group_members || [], can = (e) => !!((this._s(e)?.attributes.supported_features || 0) & 524288);
    const rows = this._c.rooms.map((r) => { const x = this._s(r.entity), y = x?.attributes || {}; return { ...r, na: !this._live(r.entity), on: x?.state === "playing", vol: Math.round((y.volume_level || 0) * 100), t: x?.state === "playing" ? [y.media_title, y.media_artist].filter(Boolean).join(" · ") || "Playing" : x?.state === "paused" ? "Paused" : this._live(r.entity) ? "Ready" : "Offline", sel: r.entity === this._sel, grp: r.entity !== this._sel && can(this._sel) && can(r.entity) ? (lead.includes(r.entity) ? 2 : 1) : 0 }; });
    const rk = JSON.stringify(rows);
    if (rk !== this._rk && Date.now() - (this._drag || 0) > 1500) {
      this._rk = rk;
      $("#rl").innerHTML = rows.map((r) => `<div class="rm ${r.sel ? "sel" : ""} ${r.na ? "na" : ""} ${r.on ? "pl" : ""}"><div class="l"><button class="go" data-s="${esc(r.entity)}" aria-pressed="${r.sel}"><span class="ic"><ha-icon icon="${esc(r.icon)}"></ha-icon></span><div><b>${esc(r.name)}</b><small>${esc(r.t)}</small></div></button>${r.grp ? `<button class="btn ${r.grp === 2 ? "on" : ""}" data-g="${esc(r.entity)}" aria-label="${r.grp === 2 ? "Remove from" : "Add to"} the group"><ha-icon icon="mdi:${r.grp === 2 ? "link-variant" : "link-variant-plus"}"></ha-icon></button>` : ""}</div>${r.na ? "" : `<div class="v"><ha-icon icon="mdi:volume-medium"></ha-icon><input type="range" min="0" max="100" value="${r.vol}" data-v="${esc(r.entity)}" aria-label="${esc(r.name)} volume"><span>${r.vol}</span></div>`}</div>`).join("");
    } else if (rk !== this._rk) { clearTimeout(this._rt); this._rt = setTimeout(() => this._sync(), 1600); }
    this._progress();
  }
  _progress() {
    if (!this._built) return;
    const s = this._s(this._sel), a = s?.attributes || {}, d = a.media_duration, show = d && ["playing", "paused"].includes(s.state); let p = a.media_position || 0;
    if (show && s.state === "playing" && a.media_position_updated_at) p += (Date.now() - new Date(a.media_position_updated_at)) / 1000;
    p = Math.min(p, d || 0); const f = (n) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`, [x, y] = this.$("#tm").children;
    this.$("#pb i").style.width = show ? `${(p / d) * 100}%` : 0; x.textContent = show ? f(p) : ""; y.textContent = show ? f(d) : "";
  }
  async _queue() {
    if (!this._built || !this.isConnected || this._mv) return; const e = this._sel; let q = null, bad = false;
    if (this._live(e)) try { q = await this._ws("queue", { entity_id: e }); } catch (x) { bad = !/no queue/.test(x?.message || ""); console.debug("wall-music-card: no queue", x); }
    if (e === this._sel && !this._mv) this._setQ(q, bad);
  }
  _ws(t, d) { return this._h.connection.sendMessagePromise({ type: `wall_music/${t}`, ...d }); }
  async _edit(d) {
    const e = this._sel; try { const q = await this._ws("edit", { entity_id: e, ...d }); if (e === this._sel) this._setQ(q); if (d.action === "autoplay") this._toast(d.on ? "Autoplay on: similar songs follow when the list ends" : "Autoplay off: the music stops when the list ends"); } catch (x) { this._toast(x?.message || "That didn't work"); this._queue(); }
  }
  _setQ(q, bad) { this._qq = q; this._qbad = bad; this._auto = !!q?.autoplay; const b = this.$("#auto"); b.style.display = q ? "" : "none"; b.classList.toggle("on", this._auto); b.setAttribute("aria-pressed", this._auto); b.textContent = `Autoplay ${this._auto ? "on" : "off"}`; this._drawQ(); }
  _drawQ() {
    const I = this._qq?.items || [], o = this.$("#ql"), y = o.scrollTop, B = (q, i, t) => `<button class="btn" data-q="${q}"><ha-icon icon="mdi:${i}"></ha-icon>${t}</button>`; if (!I.some((r) => r.id === this._qsel)) this._qsel = null;
    this.$("#qh").textContent = I.length ? `Up next · ${this._qq.total}` : "Up next";
    o.innerHTML = I.map((r) => { const on = r.id === this._qsel, src = r.auto ? "added by Autoplay" : r.from ? `from ${r.from}` : "";
      return `<div class="qi ${on ? "on" : ""}" data-id="${esc(r.id)}"><div class="l"><button class="g" data-o="${esc(r.id)}" aria-expanded="${on}"><b>${esc(r.name)}</b><small>${esc([r.artist, src].filter(Boolean).join(" · "))}</small></button>${r.locked ? '<span class="lk" title="Already loaded by the speaker"><ha-icon icon="mdi:lock-outline"></ha-icon></span>' : '<span class="dr" aria-hidden="true"><ha-icon icon="mdi:drag-horizontal-variant"></ha-icon></span>'}</div>${on ? `<div class="qa">${B("play", "play", "Play now")}${r.locked ? "" : B("next", "playlist-play", "Play next") + B("end", "playlist-plus", "To the end") + B("remove", "close", "Remove")}</div>` : ""}</div>`; }).join("") + (this._qq?.total > I.length ? `<div class="msg">and ${this._qq.total - I.length} more</div>` : "") || `<div class="msg">${this._qbad ? "The queue could not be read" : "Nothing queued"}</div>`;
    o.scrollTop = y;
  }
  /* Drag a song by its handle. The list is sent as "move by n places" when the finger lifts. */
  _wireDrag() {
    const o = this.$("#ql"); let d = null;
    o.addEventListener("pointerdown", (e) => {
      const h = e.target.closest(".dr"); if (!h || d) return; e.preventDefault(); if (this._qsel) { this._qsel = null; this._drawQ(); }
      const id = (h.closest(".qi") || {}).dataset?.id, el = [...o.querySelectorAll(".qi")].find((x) => x.dataset.id === id); if (!el) return;
      o.setPointerCapture(e.pointerId); const rows = [...o.querySelectorAll(".qi")], from = rows.indexOf(el), low = rows.findIndex((x) => x.querySelector(".dr"));
      d = { el, rows, from, to: from, low, y: e.clientY, s: o.scrollTop, hgt: el.offsetHeight, p: e.pointerId, last: e.clientY }; this._mv = true; el.classList.add("mv");
      d.t = setInterval(() => { const b = o.getBoundingClientRect(), v = d.last < b.top + 40 ? -9 : d.last > b.bottom - 40 ? 9 : 0; if (v) { o.scrollTop += v; place(); } }, 16);
    });
    const place = () => {
      const dy = d.last - d.y + o.scrollTop - d.s; d.to = Math.max(d.low, Math.min(d.rows.length - 1, d.from + Math.round(dy / d.hgt)));
      d.rows.forEach((r, i) => (r.style.transform = i === d.from ? `translateY(${Math.max((d.low - d.from) * d.hgt, Math.min((d.rows.length - 1 - d.from) * d.hgt, dy))}px)` : i > d.from && i <= d.to ? `translateY(${-d.hgt}px)` : i < d.from && i >= d.to ? `translateY(${d.hgt}px)` : ""));
    };
    o.addEventListener("pointermove", (e) => { if (d && e.pointerId === d.p) { d.last = e.clientY; place(); } });
    const end = (e) => {
      if (!d || e.pointerId !== d.p) return; clearInterval(d.t); const { from, to } = d, ok = e.type === "pointerup"; d = null; this._mv = false;
      const I = this._qq?.items; if (ok && I && from !== to) { const [it] = I.splice(from, 1); I.splice(to, 0, it); this._drawQ(); this._edit({ action: "move", item_id: it.id, shift: to - from }); } else this._drawQ();
    };
    o.addEventListener("pointerup", end); o.addEventListener("pointercancel", end);
  }
  async _show(m) {
    this._top = this.$("#grid").scrollTop; const o = (this._open = { m, rows: null }); this._pick = m; this._grid(); this.$("#grid").scrollTop = 0;
    try { const r = await this._ws("tracks", { config_entry_id: this._c.config_entry_id, uri: m.uri }); Object.assign(o, { rows: r.tracks, dynamic: r.dynamic, more: r.more }); } catch (e) { o.rows = []; o.fail = e?.message || "The songs could not be read"; }
    if (this._open === o) this._grid();
  }
  async _browse() {
    const run = (this._run = (this._run || 0) + 1), E = this._c.config_entry_id; this._pick = null; this._items = null; this._grid();
    let out = []; const lib = (t, x = {}) => this._mass("get_library", { config_entry_id: E, media_type: t, limit: 60, ...x }).then((r) => r.items || []);
    try {
      if (this._q.length > 1) { const r = await this._mass("search", { config_entry_id: E, name: this._q, limit: 8 }); out = ["tracks", "artists", "albums", "playlists", "radio"].flatMap((k) => r[k] || []); }
      else if (this._tab === "fav") out = [...(this._c.pinned || []), ...(await Promise.all(["playlist", "album", "artist", "track"].map((t) => lib(t, { favorite: true }).catch(() => [])))).flat()];
      else out = await lib(this._tab);
    } catch (e) { this._fail = true; console.warn("wall-music-card", e); }
    if (run !== this._run) return; this._items = out.filter((i) => i.name && i.uri); this._grid(); this._fail = false;
  }
  _grid() {
    const $ = (q) => this.$(q), it = this._items; $("#grid").classList.toggle("list", !!this._open);
    $("#tabs").innerHTML = TABS.map(([k, n, i]) => `<button class="btn ${!this._q && this._tab === k ? "main" : ""}" data-t="${k}"><ha-icon icon="mdi:${i}"></ha-icon>${n}</button>`).join("");
    const pic = (u) => (/^(https?:\/\/|\/)/.test(u || "") ? u : null), top = $("#grid").scrollTop, O = this._open;
    if (O) {
      const m = O.m, sum = (O.rows || []).reduce((n, r) => n + (r.duration || 0), 0), len = (n) => (n ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}` : ""), hrs = sum >= 3600 ? `${Math.floor(sum / 3600)} h ${Math.round((sum % 3600) / 60)} min` : `${Math.round(sum / 60)} min`;
      const info = !O.rows ? "Loading songs…" : O.rows.length ? `${O.rows.length}${O.more ? "+" : ""} songs${sum ? ` · ${hrs}` : ""}` : cap(m.media_type);
      $("#grid").innerHTML = `<div class="hd"><button class="btn" id="back" aria-label="Back"><ha-icon icon="mdi:arrow-left"></ha-icon></button><div class="a">${pic(m.image) ? `<img src="${esc(m.image)}" alt="">` : `<ha-icon icon="${esc(m.icon || `mdi:${KIND[m.media_type] || "music"}`)}"></ha-icon>`}</div><div><b>${esc(m.name)}</b><small>${esc(m.media_type === "artist" ? `Top songs · ${info}` : info)}</small></div></div>` +
        (O.rows?.length ? O.rows.map((t, n) => `<button class="tr ${t === this._pick ? "on" : ""}" data-n="${n}"><i>${n + 1}</i><span><b>${esc(t.name)}</b><small>${esc([t.artist, t.album && m.media_type !== "album" ? t.album : ""].filter(Boolean).join(" · "))}</small></span><em>${len(t.duration)}</em></button>`).join("") : O.rows ? `<div class="msg">${esc(O.fail || (O.dynamic ? "This playlist picks new songs each time it plays, so there is no fixed list. Once it is playing, its songs are under Up next." : "No songs in here"))}</div>` : "");
      $("#grid").scrollTop = top; $("#grid").querySelectorAll("img").forEach((i) => (i.onerror = () => i.replaceWith(Object.assign(document.createElement("ha-icon"), { icon: "mdi:music" })))); return this._act2();
    }
    $("#grid").innerHTML = !it ? '<div class="msg">Loading…</div>' : it.map((m, n) => `<button class="it ${m === this._pick ? "on" : ""}" data-n="${n}"><div class="a">${pic(m.image) ? `<img loading="lazy" src="${esc(m.image)}" alt="">` : `<ha-icon icon="${esc(m.icon || `mdi:${KIND[m.media_type] || "music"}`)}"></ha-icon>`}</div><b>${esc(m.name)}</b><small>${esc((m.artists || []).map((a) => a.name).join(", ") || cap(m.media_type))}</small></button>`).join("") || `<div class="msg">${this._fail ? "Music Assistant did not answer" : this._q ? "No matches" : "Nothing here yet"}</div>`;
    $("#grid").scrollTop = top; $("#grid").querySelectorAll("img").forEach((i) => (i.onerror = () => { i.replaceWith(Object.assign(document.createElement("ha-icon"), { icon: "mdi:music" })); })); this._act2();
  }
  _act2() {
    const a = this.$("#act"), p = this._pick, O = this._open, B = (k, i, t, m) => `<button class="btn ${m ? "main" : ""}" data-a="${k}"><ha-icon icon="mdi:${i}"></ha-icon>${t}</button>`; a.style.display = p ? "flex" : "none"; if (!p) return;
    const list = LISTS.includes(p.media_type), radio = p.media_type === "radio"; a.querySelector("b").textContent = `${p.name} in ${this._room().name}`;
    this.$("#ab").innerHTML = B("now", "play", list ? "Play all" : "Play now", 1) + (list ? B("shuffle", "shuffle-variant", "Shuffle") : O && O.m.media_type !== "artist" ? B("from", "playlist-music", "Play from here") : "") + (radio ? "" : B("next", "playlist-play", "Play next") + B("add", "playlist-plus", "Add to end"));
  }
  /* A single song slips in and the queue goes on after it; a whole list or a radio station replaces the queue. */
  async _playPick(how) {
    const p = this._pick, room = this._room(), O = this._open; if (!p) return; const list = LISTS.includes(p.media_type), from = how === "from" && O, m = from ? O.m : p;
    this._toast({ next: `${p.name} plays next in ${room.name}`, add: `${p.name} added to the end in ${room.name}` }[how] || `Playing ${p.name} in ${room.name}`);
    await this._call("music_assistant", "play_media", { entity_id: room.entity, media_id: m.uri, media_type: m.media_type, enqueue: { next: "next", add: "add" }[how] || (list || from || p.media_type === "radio" ? "replace" : "play"), ...(how === "shuffle" ? { shuffle: true } : {}), ...(from ? { start_item: p.uri } : {}) });
    this._pick = O ? O.m : null; this._grid(); setTimeout(() => this._queue(), 1500); setTimeout(() => this._queue(), 5000);
  }
}
const CSS_url = (u) => String(u).replace(/["\\\n]/g, (c) => encodeURIComponent(c));
for (const [n, c] of [["wall-security-card", Security], ["wall-weather-card", Weather], ["wall-music-card", Music]]) { Object.assign(c.prototype, full); if (!customElements.get(n)) customElements.define(n, c); }
