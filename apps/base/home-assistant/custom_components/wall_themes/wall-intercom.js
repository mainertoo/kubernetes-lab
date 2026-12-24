/* wall-intercom — the family wall's Intercom page (custom:wall-intercom-card).
 * Say a message on the house speakers in the assistant's voice, or record one and play it in your
 * own. On the wall the Echo Dot is the microphone (intercom.py records an Assist turn on it); a
 * phone's browser records with its own microphone and uploads. Speakers are every Music Assistant
 * player; the picked ones are remembered on this screen. Music ducks and comes back (MA announcements),
 * and each speaker plays the message at 90% then returns to its own volume (or "as they are").
 * Config (all optional): rooms: [{entity, name, icon}], the speakers it offers, named and in order (default:
 * every Music Assistant player); Everywhere = those that are on; quick: ["Dinner's ready", …]. */
(() => {
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const QUICK = ["Dinner's ready!", "Time to leave", "Come downstairs, please", "Bedtime in 10 minutes", "Someone's at the door", "Time to get up!"];
const KEY = "wall-intercom-rooms", VKEY = "wall-intercom-volume";
function ago(ts) {
  const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60));
  if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); return h < 24 ? `${h} h ago` : new Date(ts * 1000).toLocaleDateString();
}

const CSS = `
:host{display:block}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.wrap{height:100vh;display:flex;flex-direction:column;font-family:var(--wt-font, system-ui, sans-serif);color:var(--wt-text, #1e293b);padding:18px 28px 100px;gap:16px;overflow-y:auto}
h1{margin:0;font-size:34px;font-weight:var(--wt-weight, 700);letter-spacing:-.5px}
.cols{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:20px;align-items:start}
@media(max-width:900px){.cols{grid-template-columns:1fr}.wrap{padding:14px 14px 90px}}
.box{background:var(--wt-card, var(--ha-card-background, #fff));border-radius:var(--wt-radius, 22px);box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08));padding:20px}
.box h2{margin:0 0 14px;font-size:21px;display:flex;align-items:center;gap:10px}
.seg{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:6px;border-radius:20px;background:var(--wt-track, #e5e7eb);margin-bottom:18px}
.seg button{all:unset;cursor:pointer;text-align:center;padding:14px;border-radius:15px;font:700 19px var(--wt-font, system-ui);display:flex;gap:8px;justify-content:center;align-items:center}
.seg button.on{background:var(--wt-card, #fff);box-shadow:0 1px 6px rgba(0,0,0,.12)}
textarea{width:100%;min-height:120px;resize:none;border-radius:16px;border:2px solid var(--wt-track, #e5e7eb);background:var(--wt-column, #f5f6f8);color:inherit;font:500 24px/1.35 var(--wt-font, system-ui);padding:14px 16px;outline:none}
textarea:focus{border-color:var(--wt-accent, #3b82f6)}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}
.chip{all:unset;cursor:pointer;padding:12px 18px;border-radius:999px;background:var(--wt-column, #eef0f3);font:600 17px var(--wt-font, system-ui);display:inline-flex;align-items:center;gap:8px}
.chip.on{background:var(--wt-accent, #3b82f6);color:#fff}
.chip.off{opacity:.4}
.chip ha-icon{--mdc-icon-size:22px}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.lbl{font-size:16px;opacity:.65;margin-right:4px}
.go{all:unset;cursor:pointer;margin-left:auto;padding:16px 30px;border-radius:999px;background:var(--wt-button, var(--wt-accent, #3b82f6));color:var(--wt-button-text, #fff);font:800 21px var(--wt-font, system-ui);display:inline-flex;gap:10px;align-items:center}
.go[disabled]{opacity:.4;pointer-events:none}
.go.sec{background:var(--wt-column, #eef0f3);color:inherit;margin-left:0}
.mic{display:flex;flex-direction:column;align-items:center;gap:16px;padding:10px 0 4px;text-align:center}
.big{all:unset;cursor:pointer;width:150px;height:150px;border-radius:50%;display:grid;place-items:center;background:var(--wt-accent, #3b82f6);color:#fff;box-shadow:0 8px 26px color-mix(in srgb, var(--wt-accent, #3b82f6) 45%, transparent)}
.big ha-icon{--mdc-icon-size:70px}
.big.live{background:#dc2626;animation:p 1.2s ease-in-out infinite}
@keyframes p{0%,100%{box-shadow:0 0 0 0 rgba(220,38,38,.5)}50%{box-shadow:0 0 0 26px rgba(220,38,38,0)}}
.hint{font-size:19px;opacity:.75;max-width:460px;line-height:1.35}
.clip{width:100%;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:16px;background:var(--wt-column, #f5f6f8)}
.clip q{font-size:20px;font-style:italic}
.warn{color:#b45309;font-weight:600}
.err{color:#dc2626;font-weight:600;font-size:17px;margin-top:10px}
.ok{color:#15803d;font-weight:700;font-size:18px;margin-top:10px}
.small{all:unset;cursor:pointer;font:600 16px var(--wt-font, system-ui);opacity:.75;text-decoration:underline}
.recent{display:flex;flex-direction:column;gap:10px}
.recent div{display:flex;gap:12px;align-items:flex-start;font-size:17px}
.recent ha-icon{--mdc-icon-size:22px;opacity:.6;flex:none;margin-top:2px}
.recent small{display:block;opacity:.6;font-size:14px;margin-top:2px}
.none{opacity:.6;font-size:17px}
`;

class WallIntercom extends HTMLElement {
  setConfig(c) { this._c = c || {}; }
  set hass(h) { const first = !this._h; this._h = h; if (first && this.isConnected) this._load(); }
  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
  connectedCallback() {
    if (!this.shadowRoot) {
      this._mode = "say"; this._voice = "spark"; this._loud = localStorage.getItem(VKEY) !== "asis";
      try { this._pick = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { this._pick = null; }
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${CSS}</style><div class="wrap"><h1>Intercom</h1><div class="cols"><div class="box main"></div><div><div class="box spk"></div><div class="box rec" style="margin-top:20px"><h2><ha-icon icon="mdi:history"></ha-icon>Sent</h2><div class="recent"></div></div></div></div></div>`;
      this.shadowRoot.addEventListener("click", (e) => this._click(e));
    }
    this._fit(); this._winH = () => this._fit(); window.addEventListener("resize", this._winH);
    if (this._h) this._load();
    this._tick = setInterval(() => this._drawRecent(), 60000);
  }
  disconnectedCallback() { window.removeEventListener("resize", this._winH); clearInterval(this._tick); this._stopLocal(); }
  _fit() { const w = this.shadowRoot?.querySelector(".wrap"); if (w) w.style.height = `${Math.max(400, window.innerHeight - Math.max(0, this.getBoundingClientRect().top))}px`; }
  _ws(type, extra = {}) { return this._h.connection.sendMessagePromise({ type: `wall_intercom/${type}`, ...extra }); }

  async _load() {
    try {
      const r = await this._ws("rooms");
      const named = Object.fromEntries((this._c.rooms || []).map((x, i) => [x.entity, { ...x, i }]));
      this._rooms = r.rooms.map((x) => ({ ...x, name: named[x.entity_id]?.name || x.name, icon: named[x.entity_id]?.icon || "mdi:speaker", i: named[x.entity_id]?.i ?? 99 }))
        .sort((a, b) => a.i - b.i || a.name.localeCompare(b.name));
      if (this._c.rooms?.length) this._rooms = this._rooms.filter((x) => x.i < 99);   // only the speakers the page names
      this._sat = r.satellite;
      this._recent = (await this._ws("recent")).recent;
    } catch (err) { this._fail = err.message || String(err); }
    this._draw();
    // a phone's own microphone; the kiosk's Chromium never answers enumerateDevices, so don't wait on it
    if (navigator.mediaDevices?.getUserMedia && window.isSecureContext) {
      const devs = await Promise.race([navigator.mediaDevices.enumerateDevices().catch(() => []), new Promise((ok) => setTimeout(() => ok([]), 1500))]);
      const local = devs.some((d) => d.kind === "audioinput");
      if (local !== !!this._local) { this._local = local; if (this._mode === "rec") this._drawMain(); }
    }
  }

  /* ---------- speakers ---------- */
  _chosen() {   // null = everywhere
    if (!this._pick) return null;
    const ok = this._pick.filter((e) => this._rooms?.some((r) => r.entity_id === e));
    return ok.length ? ok : null;
  }
  _drawSpk() {
    const el = this.shadowRoot.querySelector(".spk"), ch = this._chosen();
    if (!this._rooms) { el.innerHTML = `<h2><ha-icon icon="mdi:speaker-multiple"></ha-icon>Speakers</h2><div class="none">${this._fail ? esc(this._fail) : "Loading…"}</div>`; return; }
    el.innerHTML = `<h2><ha-icon icon="mdi:speaker-multiple"></ha-icon>Play on</h2>
      <div class="chips"><button class="chip ${ch ? "" : "on"}" data-all><ha-icon icon="mdi:home-sound-out"></ha-icon>Everywhere</button>
      ${this._rooms.map((r) => `<button class="chip ${ch?.includes(r.entity_id) ? "on" : ""} ${r.available ? "" : "off"}" data-spk="${esc(r.entity_id)}"><ha-icon icon="${esc(r.icon)}"></ha-icon>${esc(r.name)}</button>`).join("")}</div>
      <div class="row" style="margin-top:4px"><span class="lbl">Volume</span>
        <button class="chip ${this._loud ? "on" : ""}" data-loud="1"><ha-icon icon="mdi:volume-high"></ha-icon>Loud (90%)</button>
        <button class="chip ${this._loud ? "" : "on"}" data-loud="0"><ha-icon icon="mdi:volume-medium"></ha-icon>As they are</button></div>
      <div class="none" style="margin-top:12px">${ch ? `${ch.length} speaker${ch.length > 1 ? "s" : ""}` : "Every speaker that's on"}. ${this._loud ? "Each plays the message at 90%, then goes back to its own volume." : "Each plays the message at its own volume."} Music turns down for the message, then comes back.</div>`;
  }
  _toggle(e) {
    let ch = this._chosen() || [];
    ch = ch.includes(e) ? ch.filter((x) => x !== e) : [...ch, e];
    this._pick = ch.length ? ch : null;
    localStorage.setItem(KEY, JSON.stringify(this._pick)); this._drawSpk();
  }

  /* ---------- main box ---------- */
  _draw() { if (!this.shadowRoot) return; this._drawMain(); this._drawSpk(); this._drawRecent(); }
  _drawMain() {
    const el = this.shadowRoot.querySelector(".main"), say = this._mode === "say";
    const keep = el.querySelector("textarea")?.value ?? this._text ?? "";
    el.innerHTML = `<div class="seg"><button data-mode="say" class="${say ? "on" : ""}"><ha-icon icon="mdi:keyboard-outline"></ha-icon>Type a message</button>
      <button data-mode="rec" class="${say ? "" : "on"}"><ha-icon icon="mdi:microphone"></ha-icon>Record a message</button></div>
      ${say ? this._sayHtml() : this._recHtml()}<div class="msg">${this._msg || ""}</div>`;
    const t = el.querySelector("textarea");
    if (t) { t.value = keep; t.addEventListener("input", () => { this._text = t.value; this._sendable(); }); this._sendable(); }
  }
  _sayHtml() {
    const quick = this._c.quick || QUICK;
    return `<textarea placeholder="Type what to say…" maxlength="400"></textarea>
      <div class="chips">${quick.map((q) => `<button class="chip" data-quick="${esc(q)}">${esc(q)}</button>`).join("")}</div>
      <div class="row"><span class="lbl">Voice</span>
        <button class="chip ${this._voice === "spark" ? "on" : ""}" data-voice="spark">Assistant</button>
        <button class="chip ${this._voice === "piper" ? "on" : ""}" data-voice="piper">Piper</button>
        <button class="go" data-send="text"><ha-icon icon="mdi:bullhorn"></ha-icon>Announce</button></div>`;
  }
  _recHtml() {
    const c = this._clip, st = this._rec;
    if (c) return `<div class="clip"><b>${c.seconds ? `${c.seconds} second message` : "Your message"}</b>
        ${c.heard ? `<q>${esc(c.heard)}</q>` : ""}${c.quiet ? `<span class="warn">That sounded very quiet. Play it to check, or record again closer to the microphone.</span>` : ""}
        <audio controls preload="auto" src="${esc(c.url)}" style="width:100%"></audio>
        <div class="row"><button class="go sec" data-again><ha-icon icon="mdi:restart"></ha-icon>Record again</button>
        <button class="go" data-send="clip"><ha-icon icon="mdi:bullhorn"></ha-icon>Announce</button></div></div>`;
    const dot = !!this._sat, live = st === "dot" || st === "local";
    const hint = st === "dot" ? "Speak now, at the Echo Dot. It stops when you stop talking." :
      st === "local" ? "Recording… tap to stop." : st === "saving" ? "Getting your recording…" :
      dot ? "Tap, wait for “Go ahead”, then speak at the Echo Dot." : "No microphone is set up for the wall.";
    return `<div class="mic"><button class="big ${live ? "live" : ""}" data-record="${dot ? "dot" : "local"}" ${(dot || this._local) && st !== "saving" && st !== "dot" ? "" : "disabled"}><ha-icon icon="${live ? "mdi:microphone" : "mdi:microphone-outline"}"></ha-icon></button>
      <div class="hint">${hint}</div>
      ${this._local && dot && !st ? `<button class="small" data-record="local">Record on this device's microphone instead</button>` : ""}</div>`;
  }
  _sendable() { const b = this.shadowRoot.querySelector('[data-send="text"]'); if (b) b.disabled = !(this._text || "").trim() || this._busy; }
  _note(html) { this._msg = html; const m = this.shadowRoot.querySelector(".msg"); if (m) m.innerHTML = html; }

  async _click(e) {
    const b = e.target.closest("button"); if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.mode) { this._mode = d.mode; this._msg = ""; this._drawMain(); }
    else if (d.all !== undefined) { this._pick = null; localStorage.removeItem(KEY); this._drawSpk(); }
    else if (d.spk) this._toggle(d.spk);
    else if (d.loud) { this._loud = d.loud === "1"; localStorage.setItem(VKEY, this._loud ? "loud" : "asis"); this._drawSpk(); }
    else if (d.quick) { this._text = d.quick; const t = this.shadowRoot.querySelector("textarea"); if (t) { t.value = d.quick; t.blur(); } this._sendable(); }
    else if (d.voice) { this._voice = d.voice; this._drawMain(); }
    else if (d.again !== undefined) { this._clip = null; this._msg = ""; this._drawMain(); }
    else if (d.record === "dot") this._recordDot();
    else if (d.record === "local") this._rec === "local" ? this._stopLocal(true) : this._recordLocal();
    else if (d.send) this._send(d.send);
  }

  async _recordDot() {
    this._rec = "dot"; this._msg = ""; this._drawMain();
    window.wallVoiceQuiet = Date.now() + 70000;   // the voice bubble stays out of the way meanwhile
    try { this._clip = await this._ws("record"); }
    catch (err) { this._note(`<div class="err">${esc(err.message || "Recording didn't work")}</div>`); }
    finally { this._rec = null; window.wallVoiceQuiet = Date.now() + 8000; }
    this._drawMain();
  }
  async _recordLocal() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { this._note(`<div class="err">The microphone isn't allowed on this device.</div>`); return; }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
    const mr = new MediaRecorder(stream, type ? { mimeType: type } : {}), parts = [];
    mr.ondataavailable = (ev) => ev.data.size && parts.push(ev.data);
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!this._keep) return;
      this._rec = "saving"; this._drawMain();
      const blob = new Blob(parts, { type: (mr.mimeType || type || "audio/webm").split(";")[0] });
      try {
        const r = await this._h.fetchWithAuth("/api/wall_intercom/upload", { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
        const j = await r.json(); if (!r.ok) throw new Error(j.message || r.statusText);
        this._clip = { ...j, seconds: Math.round((Date.now() - this._t0) / 100) / 10 };
      } catch (err) { this._note(`<div class="err">${esc(err.message || "Upload failed")}</div>`); }
      this._rec = null; this._drawMain();
    };
    this._mr = mr; this._keep = false; this._t0 = Date.now(); mr.start();
    this._rec = "local"; this._msg = ""; this._drawMain();
    this._cap = setTimeout(() => this._stopLocal(true), 30000);
  }
  _stopLocal(keep = false) { clearTimeout(this._cap); if (this._mr?.state === "recording") { this._keep = keep; this._mr.stop(); } this._mr = null; }

  async _send(kind) {
    if (this._busy) return;
    const all = this._rooms?.filter((r) => r.available).map((r) => r.entity_id);
    const body = { targets: this._chosen() || all, voice: this._voice, volume: this._loud ? 90 : null };
    if (kind === "text") body.text = (this._text || "").trim(); else body.clip = this._clip?.clip;
    if (!body.text && !body.clip) return;
    this._busy = true; this._sendable(); this._note(`<div class="none">Sending…</div>`);
    try {
      const item = await this._ws("send", body);
      this._recent = [item, ...(this._recent || [])].slice(0, 8);
      this._note(`<div class="ok">Announced on ${esc(item.rooms.length > 3 ? `${item.rooms.length} speakers` : item.rooms.join(", "))}.</div>`);
      if (kind === "text") { this._text = ""; const t = this.shadowRoot.querySelector("textarea"); if (t) { t.value = ""; t.blur(); } }   // blur: the keyboard goes away
      else { this._clip = null; this._drawMain(); }
      this._drawRecent();
    } catch (err) { this._note(`<div class="err">${esc(err.message || "Couldn't send")}</div>`); }
    this._busy = false; this._sendable();
  }
  _drawRecent() {
    const el = this.shadowRoot?.querySelector(".recent"); if (!el) return;
    const r = this._recent || [];
    el.innerHTML = r.length ? r.map((i) => `<div><ha-icon icon="${i.clip ? "mdi:microphone" : "mdi:message-text-outline"}"></ha-icon><span>${i.clip ? "Recorded message" : esc(i.text)}<small>${esc(ago(i.at))} · ${esc(i.rooms.length > 3 ? `${i.rooms.length} speakers` : i.rooms.join(", "))}${i.by && i.by !== "voice" ? ` · ${esc(i.by)}` : i.by === "voice" ? " · by voice" : ""}</small></span></div>`).join("")
      : `<div class="none">Nothing sent yet.</div>`;
  }
}

if (!customElements.get("wall-intercom-card")) customElements.define("wall-intercom-card", WallIntercom);
window.customCards = window.customCards || [];
window.customCards.push({ type: "wall-intercom-card", name: "Wall intercom", description: "Announce typed or recorded messages on the house speakers" });
})();
