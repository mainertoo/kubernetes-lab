/* wall-news — the family wall's News page (custom:wall-news-card).
 * Headlines in tabs (Local, National, Sports, Tech; the list lives in Home Assistant, news.py),
 * newest first, refreshed every 15 minutes. Tapping a story opens it full screen: the article
 * itself when its site allows being shown inside the wall, otherwise a story card with the
 * picture and the feed's text. Both carry a QR code to read it on a phone. */
(() => {
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//.test(u || "") ? u : "");
function ago(ts) {
  if (!ts) return "";
  const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60));
  if (m < 60) return m <= 1 ? "just now" : `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24); return d === 1 ? "yesterday" : `${d} days ago`;
}

const CSS = `
:host{display:block}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.wrap{position:relative;height:100vh;display:flex;flex-direction:column;font-family:var(--wt-font, system-ui, sans-serif);color:var(--wt-text, #1e293b)}
.top{display:flex;align-items:center;gap:10px;padding:18px 28px 12px}
.top h1{margin:0 18px 0 0;font-size:34px;font-weight:var(--wt-weight, 700);letter-spacing:-.5px}
.tabs{display:flex;gap:8px;flex-wrap:wrap}
.tabs button{all:unset;cursor:pointer;padding:12px 22px;border-radius:999px;font:700 19px var(--wt-font, system-ui);background:var(--wt-column, #eef0f3)}
.tabs button.on{background:var(--wt-accent, #3b82f6);color:#fff}
.upd{margin-left:auto;font-size:15px;opacity:.6}
.list{flex:1;overflow-y:auto;padding:6px 28px 110px;display:grid;grid-template-columns:repeat(auto-fill,minmax(560px,1fr));gap:14px;align-content:start}
.story{all:unset;cursor:pointer;display:flex;gap:16px;padding:14px;border-radius:var(--wt-radius, 18px);background:var(--wt-card, var(--ha-card-background, #fff));box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08));min-height:132px}
.story:active{transform:scale(.99)}
.story .img{flex:0 0 190px;height:118px;border-radius:12px;background:var(--wt-column, #e5e7eb) center/cover no-repeat}
.story .txt{min-width:0;display:flex;flex-direction:column;gap:6px}
.story b{font-size:21px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.story small{font-size:15px;opacity:.65}
.story p{margin:0;font-size:16px;line-height:1.35;opacity:.8;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.empty{grid-column:1/-1;padding:60px;text-align:center;font-size:20px;opacity:.6}
.open{position:fixed;inset:0;z-index:800;background:var(--wt-solid, #fff);display:flex;flex-direction:column}
.bar{display:flex;align-items:center;gap:14px;padding:10px 16px;border-bottom:1px solid var(--wt-track, #e5e7eb);background:var(--wt-solid, #fff)}
.bar button{all:unset;cursor:pointer;display:grid;place-items:center;width:56px;height:56px;border-radius:14px;background:var(--wt-column, #eef0f3)}
.bar button ha-icon{--mdc-icon-size:30px}
.bar .t{flex:1;min-width:0}.bar .t b{display:block;font-size:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bar .t small{font-size:15px;opacity:.65}
iframe{flex:1;border:0;width:100%;background:#fff}
.qr{position:absolute;right:20px;bottom:20px;background:#fff;color:#111;padding:12px 12px 8px;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.3);text-align:center;font:600 14px var(--wt-font, system-ui)}
.qr svg{display:block;width:180px;height:180px}
.hide{display:none!important}
.read{flex:1;overflow-y:auto;padding:30px 40px 60px}
.read .in{max-width:980px;margin:0 auto;display:grid;grid-template-columns:1fr 240px;gap:36px;align-items:start}
.read h2{margin:0 0 10px;font-size:40px;line-height:1.15;letter-spacing:-.5px}
.read .src{font-size:17px;opacity:.65;margin-bottom:22px}
.read img{width:100%;max-height:460px;object-fit:cover;border-radius:18px;margin-bottom:24px}
.read p{font-size:22px;line-height:1.55;margin:0 0 16px}
.read .side{position:sticky;top:0;text-align:center;font:600 16px var(--wt-font, system-ui)}
.read .side svg{width:220px;height:220px;display:block;margin:0 auto 10px;border-radius:12px;background:#fff;padding:8px}
.read .note{opacity:.6;font-size:17px;margin-top:20px}
.loading{position:absolute;inset:0;display:grid;place-items:center;font-size:20px;opacity:.6;pointer-events:none}
`;

class WallNews extends HTMLElement {
  setConfig(c) { this._c = c || {}; }
  set hass(h) { this._h = h; if (this.isConnected) this._sub(); }
  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${CSS}</style><div class="wrap"><div class="top"><h1>News</h1><div class="tabs"></div><span class="upd"></span></div><div class="list"></div></div>`;
      this.shadowRoot.querySelector(".tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { this._tab = b.dataset.id; this._draw(); this.shadowRoot.querySelector(".list").scrollTop = 0; } });
      this.shadowRoot.querySelector(".list").addEventListener("click", (e) => { const b = e.target.closest(".story"); if (b) this._open(b.dataset.id); });
    }
    this._fit(); this._winH = () => this._fit(); window.addEventListener("resize", this._winH);
    this._sub(); this._tick = setInterval(() => this._draw(), 60000);
    this._bye = () => this._close(); window.addEventListener("location-changed", this._bye);
  }
  disconnectedCallback() {
    window.removeEventListener("resize", this._winH); window.removeEventListener("location-changed", this._bye);
    clearInterval(this._tick); this._un?.then((f) => f()).catch(() => {}); this._un = null; this._close();
  }
  _fit() { const w = this.shadowRoot?.querySelector(".wrap"); if (w) w.style.height = `${Math.max(400, window.innerHeight - Math.max(0, this.getBoundingClientRect().top))}px`; }
  _sub() {
    if (this._un || !this._h || !this.isConnected) return;
    this._un = this._h.connection.subscribeMessage((m) => { this._d = m; this._draw(); }, { type: "wall_news/subscribe" });
    this._un.catch((err) => { this._un = null; this.shadowRoot.querySelector(".list").innerHTML = `<div class="empty">News is not available: ${esc(err.message || err.code)}</div>`; });
  }
  _draw() {
    const d = this._d, r = this.shadowRoot; if (!d || !r) return;
    if (!d.groups.some((g) => g.id === this._tab)) this._tab = (d.groups.find((g) => g.items.length) || d.groups[0])?.id;
    r.querySelector(".tabs").innerHTML = d.groups.map((g) => `<button data-id="${esc(g.id)}" class="${g.id === this._tab ? "on" : ""}">${esc(g.name)}</button>`).join("");
    r.querySelector(".upd").textContent = d.updated ? `Updated ${ago(d.updated)}` : "Loading headlines…";
    const items = d.groups.find((g) => g.id === this._tab)?.items || [];
    this._items = Object.fromEntries(d.groups.flatMap((g) => g.items).map((i) => [i.id, i]));
    r.querySelector(".list").innerHTML = items.length ? items.map((i) => `<button class="story" data-id="${esc(i.id)}">
      ${safeUrl(i.image) ? `<span class="img" style="background-image:url('${esc(i.image).replace(/'/g, "%27")}')"></span>` : ""}
      <span class="txt"><b>${esc(i.title)}</b><small>${esc(i.source)}${i.ts ? ` · ${esc(ago(i.ts))}` : ""}</small>${i.summary ? `<p>${esc(i.summary)}</p>` : ""}</span></button>`).join("")
      : `<div class="empty">${d.updated ? "No headlines here yet." : "Loading headlines…"}</div>`;
  }
  async _open(id) {
    const i = this._items?.[id]; if (!i) return;
    this._close();
    const o = document.createElement("div"); o.className = "open";
    o.innerHTML = `<div class="bar"><button class="x" aria-label="Close"><ha-icon icon="mdi:close"></ha-icon></button>
      <span class="t"><b>${esc(i.title)}</b><small>${esc(i.source)}${i.ts ? ` · ${esc(ago(i.ts))}` : ""}</small></span>
      <button class="q" aria-label="Show or hide the QR code" title="Read on your phone"><ha-icon icon="mdi:qrcode"></ha-icon></button></div><div class="loading">Opening…</div>`;
    o.querySelector(".x").onclick = () => this._close();
    this.shadowRoot.querySelector(".wrap").append(o); this._o = o;
    let r;
    try { r = await this._h.connection.sendMessagePromise({ type: "wall_news/open", story: id }); }
    catch (err) { console.warn("wall-news: could not open the story", err); r = { frame: false, qr: "", text: [] }; }
    if (this._o !== o) return;
    o.querySelector(".loading")?.remove();
    if (r.frame && safeUrl(i.link)) {
      const f = document.createElement("iframe");
      f.src = i.link; f.referrerPolicy = "no-referrer"; f.allow = "fullscreen";
      f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");   // no popups or top navigation: a new window on the kiosk has no way back
      o.append(f);
      if (r.qr) { o.insertAdjacentHTML("beforeend", `<div class="qr">${r.qr}Read on your phone</div>`); }
    } else {
      const text = (r.text?.length ? r.text : [i.summary]).filter(Boolean);
      o.insertAdjacentHTML("beforeend", `<div class="read"><div class="in"><div>
        <h2>${esc(i.title)}</h2><div class="src">${esc(i.source)}${i.ts ? ` · ${esc(ago(i.ts))}` : ""}</div>
        ${safeUrl(i.image) ? `<img src="${esc(i.image)}" alt="">` : ""}${text.map((t) => `<p>${esc(t)}</p>`).join("")}
        <div class="note">${esc(i.source)} doesn't allow its pages inside the wall. Scan the code to read the whole story.</div></div>
        <div class="side">${r.qr || ""}Read the whole story on your phone</div></div></div>`);
    }
    o.querySelector(".q").onclick = () => o.querySelector(".qr, .side")?.classList.toggle("hide");
  }
  _close() { this._o?.remove(); this._o = null; }
}

if (!customElements.get("wall-news-card")) customElements.define("wall-news-card", WallNews);
window.customCards = window.customCards || [];
window.customCards.push({ type: "wall-news-card", name: "Wall news", description: "Headlines for the family wall" });
})();
