/*
 * Benarri nel browser: la guida della casa per chi non vuole installare l'app.
 * Legge la stessa cartella pubblica del Google Drive dell'host che legge l'App Guest
 * (guide.json, foto, file del soggiorno) e la mostra con la stessa grafica.
 *
 * Link: <pagina>?g=<id cartella ospiti>[&benarri=<id soggiorno>]
 * Nessun server: solo Drive API con una chiave limitata a questo sito.
 * I testi della guida sono sempre inseriti come testo (mai come HTML).
 */
(() => {
  "use strict";

  const API_KEY = (window.BENARRI_CONFIG || {}).apiKey || "";
  /** Chiave pubblica di licenza di Benarri Host (Play Console): verifica le ricevute nella guida. */
  const LICENSE_KEY = (window.BENARRI_CONFIG || {}).licenseKey || "";
  const DRIVE = "https://www.googleapis.com/drive/v3/files";
  const LANGS = [["it", "Italiano"], ["en", "English"], ["de", "Deutsch"], ["fr", "Français"], ["es", "Español"]];
  const POLL_MS = 5 * 60 * 1000;

  const params = new URLSearchParams(location.search);
  const folderId = idFrom(params.get("g")) || folderFromLink(params.get("link"));
  const stayId = idFrom(params.get("benarri") || params.get("s"));

  const app = document.getElementById("app");
  const dialogRoot = document.getElementById("dialog-root");

  let ui = {};          // testi dell'interfaccia per lingua (i18n/<lingua>.json, gli stessi dell'app)
  let guide = null;     // guida pubblicata
  let files = {};       // nome file -> id su Drive
  let lang = "it";
  let offline = false;
  let poweredBy = true; // dicitura "Realizzato con Benarri" (versione Free)
  let stay = null;      // file del soggiorno (date, notifiche, modulo delle letture)
  let inbox = null;     // stato locale delle notifiche di questo soggiorno
  let welcomeOpen = false;

  // ---------- utilità ----------

  function idFrom(v) { return v && /^[A-Za-z0-9_-]{10,}$/.test(v) ? v : null; }
  function folderFromLink(v) { const m = v && /\/folders\/([A-Za-z0-9_-]{10,})/.exec(v); return m ? m[1] : null; }

  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem("benarri:" + key) || "null");
      localStorage.setItem("benarri:" + key, JSON.stringify(value));
    } catch (e) { return null; }
  }

  /** Crea un elemento: h("p", {class: "x"}, "testo", figlio, ...). */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style") el.setAttribute("style", v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const ICONS = {
    wifi: ["M2 8.8a15 15 0 0 1 20 0", "M5 12.5a10 10 0 0 1 14 0", "M8.5 16.1a5 5 0 0 1 7 0", circle(12, 19.5, 1)],
    regole: ["M8 3h8l3 3v15H5V3z", "M9 10h6M9 14h6M9 18h4"],
    chiavi: [circle(8, 15, 4), "m11 12 9-9M17 6l3 3M15 8l2 2"],
    casa: ["M3 11 12 4l9 7", "M5 10v10h14V10", "M10 20v-6h4v6"],
    parcheggio: [rect(4, 3, 16, 18, 3), "M10 17V8h3a2.5 2.5 0 0 1 0 5h-3"],
    contatti: ["M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"],
    bus: [rect(4, 3, 16, 14, 3), "M4 10h16M7 17v3M17 17v3", circle(8, 13.5, .8), circle(16, 13.5, .8)],
    servizi: ["M4 18h16", "M5 18a7 7 0 0 1 14 0", "M12 11V9", "M10 9h4"],
    documento: ["M7 3h7l5 5v13H7z", "M14 3v5h5", "M10 13h6M10 17h4"],
    emergenze: ["M12 3 2 20h20z", "M12 10v4M12 17v.5"],
    back: ["m15 6-6 6 6 6"],
    chevron: ["m9 6 6 6-6 6"],
    mappa: ["M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z", circle(12, 10, 2.4)],
    campanella: ["M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z", "M10 21a2.2 2.2 0 0 0 4 0"],
    info: [circle(12, 12, 9), "M12 11v5M12 8v.5"],
  };
  function circle(cx, cy, r) { return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`; }
  function rect(x, y, w, hh, rx) {
    return `M${x + rx} ${y}h${w - 2 * rx}a${rx} ${rx} 0 0 1 ${rx} ${rx}v${hh - 2 * rx}a${rx} ${rx} 0 0 1 ${-rx} ${rx}h${-(w - 2 * rx)}a${rx} ${rx} 0 0 1 ${-rx} ${-rx}v${-(hh - 2 * rx)}a${rx} ${rx} 0 0 1 ${rx} ${-rx}z`;
  }
  function icon(name, size, stroke) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", size || 24);
    svg.setAttribute("height", size || 24);
    for (const d of ICONS[name] || ICONS.info) {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("fill", "none");
      p.setAttribute("stroke", "currentColor");
      p.setAttribute("stroke-width", stroke || 2);
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
      svg.append(p);
    }
    return svg;
  }

  function s(key) { return (ui[lang] && ui[lang][key]) || (ui.it && ui.it[key]) || ""; }
  function def() { return guide.property.defaultLanguage || "it"; }
  function mediaName(ref) { return ref && ref.startsWith("media:") ? ref.slice(6) : null; }

  /** Indirizzo di un'immagine della guida (Drive, con la chiave del sito). */
  function mediaUrl(ref) {
    const name = mediaName(ref);
    if (!name) return null;
    const m = (guide.media || {})[name];
    const id = (m && m.remoteId && Object.values(files).includes(m.remoteId) ? m.remoteId : null) || files[(m && m.file) || name];
    return id ? `${DRIVE}/${id}?alt=media&key=${API_KEY}` : null;
  }
  function mediaId(ref) {
    const name = mediaName(ref);
    const m = name && (guide.media || {})[name];
    return (m && m.remoteId) || (name && files[(m && m.file) || name]) || null;
  }

  /** Testi di una sezione nella lingua scelta, con ripiego sulla predefinita (come SectionText). */
  function textOf(sec) {
    const own = (sec.i18n || {})[lang] || {};
    const base = (sec.i18n || {})[def()] || {};
    const raw = (id) => (id in own ? own[id] : base[id]);
    const get = (id) => { const v = raw(id); return typeof v === "string" ? v : ""; };
    return {
      get, raw,
      baseRaw: (id) => base[id],
      has: (id) => id != null && raw(id) != null,
      title: get("title") || sec.key,
      data: sec.data || {},
      keys: Object.keys(base),
      alt(ref, fallback) {
        const m = (guide.media || {})[mediaName(ref)];
        return (m && m.alt && (m.alt[lang] || m.alt[def()])) || fallback || "";
      },
    };
  }

  function visibleSections() {
    return (guide.sections || [])
      .filter((x) => x.visible !== false && !(x.type === "services" && !((x.data || {}).services || []).length))
      .sort((a, b) => a.position - b.position);
  }

  function euro(cents) {
    const n = Number(cents);
    if (!Number.isFinite(n)) return null;
    const euros = Math.trunc(n / 100);
    const rest = String(Math.abs(n % 100)).padStart(2, "0");
    return String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + rest + " €";
  }
  function prettyHours(v) { return v.replace(/-/g, "–").replace(/^0(\d):/, "$1:").replace(/–0(\d):/, "–$1:"); }
  function prettyShort(n) { return /^\d{6}$/.test(n) ? n.slice(0, 3) + "." + n.slice(3) : n; }
  /** Numero leggibile all'italiana: +39 345 000 0101, +39 050 541600. */
  function prettyPhone(num) {
    const d = num.replace(/[^\d+]/g, "");
    const m = /^\+39(\d+)$/.exec(d);
    if (!m) return num;
    const r = m[1];
    if (r.startsWith("3") && r.length >= 9) return `+39 ${r.slice(0, 3)} ${r.slice(3, 6)} ${r.slice(6)}`;
    if (r.startsWith("0")) {
      const area = /^0[26]/.test(r) ? 2 : (/^0\d[0-9]/.test(r) && r.length > 9 ? 4 : 3);
      return `+39 ${r.slice(0, area)} ${r.slice(area)}`;
    }
    if (r.startsWith("8")) return `+39 ${r.slice(0, 3)} ${r.slice(3)}`;
    return `+39 ${r}`;
  }
  function tel(num) { return "tel:" + num.replace(/[^\d+]/g, ""); }
  function dateIt(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; }
  function dateTimeIt(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    const p = (x) => String(x).padStart(2, "0");
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function directions(geo) { return `https://www.google.com/maps/dir/?api=1&destination=${geo}`; }
  function geoText(g) {
    if (!g) return null;
    if (typeof g === "string") { const m = /(-?\d{1,3}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)/.exec(g); return m ? `${m[1]},${m[2]}` : null; }
    return g.lat != null && g.lng != null ? `${Number(g.lat).toFixed(6)},${Number(g.lng).toFixed(6)}` : null;
  }

  const TONES = {
    warm: ["#FDEBD8", "#8A4500"], cool: ["#DDF3FC", "#0A6E96"], danger: ["#FCE8E6", "#8E1B1B"],
    yellow: ["#FFF3B0", "#6B5600"], fuchsia: ["#FBE0F1", "#8A1A63"],
  };
  function tag(text, toneName) {
    const [bg, fg] = TONES[toneName] || ["var(--chip-bg)", "var(--primary)"];
    return h("span", { class: "tag", style: `background:${bg};color:${fg}` }, text);
  }
  function card(cls, ...kids) { return h("div", { class: "card " + (cls || "") }, ...kids); }
  function para(text, cls) { return h("p", { class: cls }, text); }
  function photo(ref, alt, maxHeight, contain) {
    const url = mediaUrl(ref);
    if (!url) return null;
    return h("img", {
      class: "photo" + (contain ? " contain" : ""), src: url, alt: alt || "", loading: "lazy",
      style: maxHeight ? `max-height:${maxHeight}px` : null,
    });
  }
  function callButton(label, num, color) {
    return h("a", { class: "btn", href: tel(num), style: `background:${color || "var(--primary)"}` }, label);
  }
  function mapButton(geo, label, bg, fg) {
    const g = geoText(geo);
    if (!g) return null;
    return h("a", { class: "map-btn", href: directions(g), target: "_blank", rel: "noopener", "aria-label": label, style: `background:${bg};color:${fg}` },
      icon("mappa", 24, 2.2));
  }

  // ---------- Drive ----------

  async function driveJson(url) {
    const r = await fetch(url);
    if (!r.ok) { const e = new Error("Drive " + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  async function listFolder(id) {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
    const out = [];
    let page = "";
    do {
      const j = await driveJson(`${DRIVE}?q=${q}&pageSize=200&fields=nextPageToken,files(id,name,mimeType,modifiedTime,owners(permissionId))&key=${API_KEY}${page ? "&pageToken=" + page : ""}`);
      out.push(...(j.files || []));
      page = j.nextPageToken || "";
    } while (page);
    return out.filter((f) => f.mimeType !== "application/vnd.google-apps.folder");
  }
  function download(id) { return driveJson(`${DRIVE}/${id}?alt=media&key=${API_KEY}`); }

  /** Aggiorna la guida dalla cartella: scarica guide.json solo se è cambiato. */
  async function syncGuide() {
    const cached = store("guide:" + folderId);
    const list = await listFolder(folderId);
    const g = list.find((f) => f.name === "guide.json");
    if (!g) return { found: false };
    const version = g.modifiedTime || g.id;
    const fileMap = {};
    for (const f of list) if (f !== g) fileMap[f.name] = f.id;
    let data = cached && cached.version === version ? cached.guide : null;
    if (!data) data = await download(g.id);
    const owner = ((g.owners || [])[0] || {}).permissionId || null;
    poweredBy = await showsBranding(data, owner);
    store("guide:" + folderId, { version, guide: data, files: fileMap, poweredBy });
    const changed = !guide || !cached || cached.version !== version;
    guide = data;
    files = fileMap;
    return { found: true, changed };
  }

  // ---------- Licenza (come Guide.showsBranding nell'app) ----------

  function b64bytes(b64) { return Uint8Array.from(atob(b64.trim()), (c) => c.charCodeAt(0)); }
  async function sha256hex(text) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  /**
   * La dicitura si toglie solo se la guida lo chiede (branding = false) e contiene una ricevuta Play
   * Pro o Unlimited con firma valida, pagamento completato e legata al proprietario del file.
   */
  async function showsBranding(g, owner) {
    if (!g || g.branding !== false) return true;
    if (!owner || !LICENSE_KEY || !window.crypto || !crypto.subtle) return true;
    try {
      const key = await crypto.subtle.importKey("spki", b64bytes(LICENSE_KEY), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-1" }, false, ["verify"]);
      const account = await sha256hex("benarri:" + owner);
      const products = new Set();
      for (const r of g.license || []) {
        const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64bytes(r.signature), new TextEncoder().encode(r.json));
        if (!ok) continue;
        const p = JSON.parse(r.json);
        if (p.purchaseState === 4 || p.obfuscatedAccountId !== account) continue;
        (p.productIds || [p.productId]).forEach((id) => products.add(id));
      }
      const paid = products.has("benarri_unlimited") || products.has("benarri_pro");
      return !paid;
    } catch (e) {
      return true;
    }
  }

  /** Scarica il soggiorno; se l'host l'ha eliminato le sue notifiche spariscono. */
  async function syncStay() {
    if (!stayId) return;
    inbox = store("stay:" + stayId) || { read: {}, popped: [], pending: [], first: true };
    try {
      const fresh = await download(stayId);
      if (inbox.first || !stay) {
        // Al primo collegamento le notifiche già presenti restano solo sulla campanella.
        if (inbox.first) inbox.popped = (fresh.notices || []).map((n) => n.id);
        inbox.first = false;
      }
      stay = fresh;
      inbox.stay = fresh;
    } catch (e) {
      if (e.status === 403 || e.status === 404) { stay = null; inbox = { read: {}, popped: [], pending: [], gone: true }; }
      else stay = inbox.stay || null;
    }
    store("stay:" + stayId, inbox);
    await flushReceipts();
  }

  /** Conferme di lettura al Google Modulo dell'host (come l'App Guest); riprovate se offline. */
  async function flushReceipts() {
    const form = stay && stay.receiptForm;
    if (!form || !inbox || !inbox.pending.length) return;
    const left = [];
    for (const r of inbox.pending) {
      try {
        const body = new URLSearchParams({ [form.stay]: r.stay, [form.id]: r.id, [form.readAt]: r.readAt });
        await fetch(form.url, { method: "POST", mode: "no-cors", body });
      } catch (e) { left.push(r); }
    }
    inbox.pending = left;
    store("stay:" + stayId, inbox);
  }
  function nowIso() { const d = new Date(); d.setMilliseconds(0); return d.toISOString().replace(".000Z", "Z"); }

  function notices() { return ((stay && stay.notices) || []).slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); }
  function unread() { return notices().filter((n) => !(inbox && inbox.read[n.id])); }
  function noticeText(map) { return (map && (map[lang] || map[def()] || Object.values(map)[0])) || ""; }

  async function markRead(n) {
    if (!inbox || inbox.read[n.id]) return;
    const at = nowIso();
    inbox.read[n.id] = at;
    if (!inbox.popped.includes(n.id)) inbox.popped.push(n.id);
    if (stay && stay.receiptForm) inbox.pending.push({ stay: stayId, id: n.id, readAt: at });
    store("stay:" + stayId, inbox);
    await flushReceipts();
  }

  // ---------- benvenuto ----------

  function welcomeKey() { return stayId && stay ? stayId : "cartella:" + folderId; }
  function needsWelcome() {
    if (stayId && !stay && !(inbox && inbox.gone)) return false; // si aspetta il soggiorno per mostrare le date
    return !(store("welcomed") || []).includes(welcomeKey());
  }
  function custom(key) { const t = guide.property.uiText || {}; return (t[lang] && t[lang][key]) || (t[def()] && t[def()][key]) || null; }

  function showWelcome() {
    welcomeOpen = true;
    const p = guide.property;
    const box = h("input", { type: "checkbox", id: "remember" });
    const go = h("button", { class: "btn", style: "background:#5A6475", "aria-disabled": "true" }, s("proceed"));
    box.addEventListener("change", () => {
      go.style.background = box.checked ? "var(--primary)" : "#5A6475";
      go.setAttribute("aria-disabled", String(!box.checked));
    });
    go.addEventListener("click", async () => {
      if (!box.checked) return;
      const done = store("welcomed") || [];
      done.push(welcomeKey());
      store("welcomed", done);
      if (stay && stay.receiptForm) {
        inbox.pending.push({ stay: stayId, id: "regole", readAt: nowIso() });
        store("stay:" + stayId, inbox);
      }
      closeDialog();
      welcomeOpen = false;
      await flushReceipts();
      maybePopup();
    });
    const logo = photo(p.branding && p.branding.logo, p.name, 110, true);
    if (logo) logo.className = "dlogo";
    openDialog(h("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "wt" },
      logo,
      h("h2", { id: "wt" }, custom("welcome") || p.name),
      stay ? h("div", { class: "dates" }, s("welcomeDates").replace("{from}", dateIt(stay.checkIn)).replace("{to}", dateIt(stay.checkOut))) : null,
      h("p", {}, custom("popupWelcome") || s("welcomeBody")),
      h("div", { class: "rules" }, custom("popupRules") || s("rulesReminder")),
      h("label", { class: "check", for: "remember" }, box, s("rulesCheck")),
      go,
    ), false);
  }

  function maybePopup() {
    if (welcomeOpen || !inbox || dialogRoot.firstChild) return;
    const n = notices().find((x) => x.push && !inbox.popped.includes(x.id) && !inbox.read[x.id]);
    if (!n) return;
    const dismiss = () => { inbox.popped.push(n.id); store("stay:" + stayId, inbox); closeDialog(); render(); maybePopup(); };
    openDialog(h("div", { class: "dialog popup", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "pt" },
      h("h2", { id: "pt" }, noticeText(n.title)),
      noticeText(n.body) ? h("p", {}, noticeText(n.body)) : null,
      h("div", { class: "actions" },
        h("button", { class: "text-btn", onclick: dismiss }, s("popupOk")),
        h("button", { class: "text-btn", onclick: () => { dismiss(); location.hash = "#notifiche"; } }, s("popupOpen"))),
    ), true);
  }

  function openDialog(el, closable) {
    dialogRoot.replaceChildren(h("div", { class: "overlay", onclick: (e) => { if (closable && e.target === e.currentTarget) closeDialog(); } }, el));
    const first = el.querySelector("input, button, a");
    if (first) first.focus();
  }
  function closeDialog() { dialogRoot.replaceChildren(); }

  // ---------- schermate ----------

  function applyBranding() {
    const c = (guide.property.branding || {}).colors || {};
    const root = document.documentElement.style;
    for (const k of ["primary", "accent", "sky", "link"]) if (/^#[0-9A-Fa-f]{6}$/.test(c[k] || "")) root.setProperty("--" + k, c[k]);
    document.querySelector('meta[name="theme-color"]').setAttribute("content", c.primary || "#1F2A37");
    document.documentElement.lang = lang;
    document.title = guide.property.name + " · Benarri";
  }

  function render() {
    if (!guide) return;
    applyBranding();
    const route = location.hash.replace(/^#/, "");
    let screen;
    if (route === "notifiche" && stayId) screen = renderNotifications();
    else if (route.startsWith("s/")) {
      const sec = (guide.sections || []).find((x) => x.key === decodeURIComponent(route.slice(2)));
      screen = sec ? renderSection(sec) : renderHome();
    } else screen = renderHome();
    app.replaceChildren(screen);
  }

  function languages() {
    const own = (guide.property.languages || []).filter((c) => LANGS.some(([l]) => l === c));
    return own.length ? own : LANGS.map(([l]) => l);
  }
  function pickLang(l) { lang = l; store("lang", l); render(); }

  function renderHome() {
    const p = guide.property;
    const secs = visibleSections();
    const wifi = secs.find((x) => x.type === "wifi");
    const emerg = secs.find((x) => x.type === "emergency");
    const tiles = secs.filter((x) => x !== wifi && x !== emerg);
    const langs = languages();
    const welcome = custom("welcome") || p.name;
    const logoUrl = mediaUrl(p.branding && p.branding.logo);
    const n = unread().length;

    const hero = h("header", { class: "hero" },
      h("div", { class: "topbar" },
        h("div", { class: "pills", role: "group", "aria-label": s("changeLang") },
          langs.length > 1 ? langs.map((c) => h("button", {
            class: "pill", "aria-pressed": String(c === lang), "aria-label": (LANGS.find(([l]) => l === c) || [c, c])[1],
            onclick: () => pickLang(c),
          }, c.toUpperCase())) : null),
        stayId ? h("button", {
          class: "bell", "aria-label": n === 1 ? s("notifBellOne") : s("notifBell").replace("{n}", n),
          onclick: () => { location.hash = "#notifiche"; },
        }, icon("campanella", 24, 2.2), n > 0 ? h("span", { class: "badge", "aria-hidden": "true" }, n > 9 ? "9+" : n) : null) : null),
      h("div", { class: "logo-box" }, logoUrl ? h("img", { src: logoUrl, alt: p.name }) : h("div", { class: "logo-text" }, p.name)),
      h("h1", {}, welcome),
      p.address || p.geo ? h("div", { class: "address" },
        mapButton(p.geo, s("openMap"), "#fff", "var(--primary)"),
        p.address ? h("span", {}, p.address) : null) : null);

    const cards = h("div", { class: "cards" });
    if (wifi) {
      cards.append(h("button", { class: "tile wifi-tile", onclick: () => openSection(wifi) },
        iconBox("wifi", "var(--sky)", "#fff", 48, 26),
        h("span", { class: "txt" }, h("span", { class: "lbl" }, s("wifiLabel")), h("span", { class: "ssid" }, (wifi.data || {}).ssid || "")),
        h("span", { class: "chev" }, icon("chevron", 20))));
    }
    if (tiles.length) {
      cards.append(h("div", { class: "grid" }, tiles.map((sec) => {
        const ic = sec.icon || sec.key;
        const [bg, fg] = ic === "regole" || ic === "chiavi" ? ["var(--tile-warm-bg)", "var(--tile-warm-fg)"]
          : ic === "contatti" || ic === "bus" ? ["var(--chip-bg)", "var(--primary)"] : ["var(--tile-cool-bg)", "var(--tile-cool-fg)"];
        return h("button", { class: "tile", onclick: () => openSection(sec) }, iconBox(ic, bg, fg, 40, 22), h("span", {}, textOf(sec).title));
      })));
    }
    if (emerg) {
      cards.append(h("button", { class: "tile emerg-tile", onclick: () => openSection(emerg) },
        iconBox("emergenze", "var(--danger)", "#fff", 40, 22),
        h("span", { class: "txt" }, h("div", { class: "t1" }, textOf(emerg).title), h("div", { class: "t2" }, s("emergSub")))));
    }
    return h("div", {}, hero, cards, poweredBy ? h("p", { class: "powered" }, s("poweredBy")) : null,
      appBanner(), offline ? h("p", { class: "offline" }, s("offlineCopy")) : null);
  }

  function iconBox(name, bg, fg, box, glyph) {
    return h("span", { class: "iconbox", style: `width:${box}px;height:${box}px;background:${bg};color:${fg}` }, icon(name, glyph));
  }
  function openSection(sec) { location.hash = "#s/" + encodeURIComponent(sec.key); }

  /** Su Android propone di aprire la stessa guida nell'app, se installata. */
  function appBanner() {
    if (!/Android/i.test(navigator.userAgent)) return null;
    const q = `g=${folderId}${stayId ? "&benarri=" + stayId : ""}`;
    const back = encodeURIComponent(location.href);
    const url = `intent://open?${q}#Intent;scheme=benarri;S.browser_fallback_url=${back};end`;
    return h("div", { class: "app-banner" },
      h("img", { src: "img/benarri.png", alt: "" }),
      h("span", {}, s("webAppBanner")),
      h("a", { href: url }, s("webAppOpen")));
  }

  function inner(title, body) {
    const langs = languages();
    const next = () => pickLang(langs[(langs.indexOf(lang) + 1) % langs.length]);
    return h("div", {},
      h("header", { class: "inner-head" },
        h("button", { class: "icon-btn", "aria-label": s("back"), onclick: () => { location.hash = ""; } }, icon("back", 24, 2.2)),
        h("h1", {}, title),
        langs.length > 1 ? h("button", { class: "lang-btn", "aria-label": s("changeLang"), onclick: next }, lang.toUpperCase()) : null),
      h("div", { class: "content" }, body));
  }

  function renderSection(sec) {
    const st = textOf(sec);
    const render = {
      wifi: wifiBody, rich: richBody, keys: keysBody, parking: parkingBody, contacts: contactsBody,
      bus: busBody, emergency: emergencyBody, services: servicesBody,
    }[sec.type];
    window.scrollTo(0, 0);
    return inner(st.title, render ? render(st) : []);
  }

  function wifiBody(st) {
    const out = [card("center",
      st.has("wifiTag") ? tag(st.get("wifiTag"), "cool") : null,
      h("div", { class: "ssid-big" }, st.data.ssid || ""),
      mediaUrl(st.data.qrImage) ? h("img", { class: "qr", src: mediaUrl(st.data.qrImage), alt: st.alt(st.data.qrImage, s("wifiQrAlt")) }) : null,
      st.has("qr") ? para(st.get("qr")) : null)];
    const notes = ["limit", "season"].filter((k) => st.has(k));
    if (notes.length) out.push(card("", st.has("know") ? h("h3", {}, st.get("know")) : null, notes.map((k) => para(st.get(k)))));
    return out;
  }

  function richBody(st) {
    const blocks = st.data.blocks || [];
    const lead = [];
    const cards = [];
    for (const b of blocks) {
      if (b.kind === "heading") cards.push([b]);
      else if (!cards.length) lead.push(b);
      else cards[cards.length - 1].push(b);
    }
    const out = [];
    if (lead.length) out.push(card("primary", lead.filter((b) => b.kind === "text").map((b) => para(st.get(b.text)))));
    for (const c of cards) {
      const head = c[0];
      const danger = head.tone === "danger" && head.style !== "tag";
      out.push(card(danger ? "danger" : "", c.map((b) => {
        if (b.kind === "heading") return b.style === "tag" ? tag(st.get(b.text), b.tone) : h("h3", {}, st.get(b.text));
        if (b.kind === "image") return photo(b.media, st.alt(b.media, head.text ? st.get(head.text) : ""), b.maxHeight, b.fit === "contain");
        if (b.kind === "callout" || b.tone === "danger") return para(st.get(b.text), "danger");
        return para(st.get(b.text));
      })));
    }
    return out;
  }

  function keysBody(st) {
    const out = [];
    if (st.data.intro && st.has(st.data.intro)) out.push(para(st.get(st.data.intro)));
    for (const k of st.data.keys || []) {
      const label = k.label ? st.get(k.label) : "";
      out.push(card("", tag(label, k.tone), photo(k.photo, st.alt(k.photo, label)), k.text ? para(st.get(k.text)) : null));
    }
    if (st.data.warning && st.has(st.data.warning)) out.push(card("danger", para(st.get(st.data.warning), "danger")));
    return out;
  }

  function parkingBody(st) {
    const steps = st.keys.filter((k) => /^p\d+$/.test(k));
    return [
      card("", st.has("pTag") ? tag(st.get("pTag"), "cool") : null, photo(st.data.mapImage, st.alt(st.data.mapImage, st.get("pTag")))),
      card("", st.has("howT") ? h("h3", {}, st.get("howT")) : null, photo(st.data.routeImage, st.alt(st.data.routeImage, st.get("howT"))),
        steps.map((k) => para(st.get(k)))),
      st.has("pWarn") ? card("warm", para(st.get("pWarn"))) : null,
    ];
  }

  function contactsBody(st) {
    const out = [];
    const hosts = st.data.hosts || [];
    if (hosts.length || st.has("wa")) {
      out.push(card("", st.has("wa") ? para(st.get("wa")) : null,
        hosts.map((x) => callButton(`${s("call")} ${x.label || ""} · ${prettyPhone(x.phone || "")}`, x.phone || ""))));
    }
    if (st.has("hostRide")) out.push(card("", st.has("hostRideT") ? h("h3", {}, st.get("hostRideT")) : null, para(st.get("hostRide"))));
    const places = st.data.places || [];
    if (places.length) {
      out.push(card("", st.has("shopT") ? h("h3", {}, st.get("shopT")) : null, places.map((pl) => {
        const coin = pl.kind === "laundry" && st.has("coin") ? ` (${st.get("coin")})` : "";
        const near = pl.nearest && st.has("nearest") ? ` (${st.get("nearest")})` : "";
        const rest = [pl.hours ? prettyHours(pl.hours) : null, pl.address ? pl.address + near : null].filter(Boolean);
        return h("div", { class: "line" },
          h("div", { class: "grow" }, h("b", {}, (pl.name || "") + coin), rest.map((r) => " · " + r).join("")),
          mapButton(pl.geo, `${s("openMap")}: ${pl.name || ""}`, "var(--chip-bg)", "var(--primary)"));
      })));
    }
    const transport = st.data.transport || [];
    if (transport.length) {
      out.push(card("", st.has("moveT") ? h("h3", {}, st.get("moveT")) : null, transport.map((tr) => {
        const airport = "flightInfoPhone" in tr;
        const name = airport && st.has("airport") ? st.get("airport") : tr.name || "";
        const chips = [];
        if (tr.phone) {
          const label = airport && st.has("switchboard") ? st.get("switchboard") : tr.phone.startsWith("+39800") && st.has("tollFree") ? st.get("tollFree") : null;
          chips.push(phoneChip(label, tr.phone, tr.hours));
        }
        if (tr.phoneAbroad) chips.push(phoneChip(st.get("abroad") || null, tr.phoneAbroad, tr.hoursAbroad));
        if (tr.flightInfoPhone) chips.push(phoneChip(st.get("flightInfo") || null, tr.flightInfoPhone, tr.flightInfoHours));
        return h("div", { class: "transport" },
          h("div", { class: "line" }, h("span", { class: "name" }, name), mapButton(tr.geo, `${s("openMap")}: ${name}`, "var(--chip-bg)", "var(--primary)")),
          chips.length ? h("div", { class: "chips" }, chips) : null,
          tr.url ? h("a", { class: "weblink", href: tr.url, target: "_blank", rel: "noopener" }, tr.url.replace(/^https:\/\//, "").replace(/^www\./, "")) : null);
      })));
    }
    return out;
  }
  function phoneChip(label, num, hours) {
    return h("a", { class: "chip", href: tel(num) },
      label ? h("small", {}, label) : null, h("strong", {}, prettyPhone(num)), hours ? h("small", {}, prettyHours(hours)) : null);
  }

  function busBody(st) {
    const deps = st.data.departures || {};
    const dirs = Object.keys(deps);
    let toCity = true;
    let weekday = true;
    const box = h("div", { class: "card" });
    const pill = (label, on, act) => h("button", { class: "toggle", "aria-pressed": String(on), onclick: act }, label);
    const draw = () => {
      const dir = deps[dirs[toCity ? 0 : 1]] || {};
      const times = dir[weekday ? "monSat" : "holidays"] || [];
      box.replaceChildren(
        h("div", { class: "times-cap" }, `${toCity ? st.get("capTo") : st.get("capFrom")} · ${weekday ? st.get("capFer") : st.get("capFest")}`),
        h("div", { class: "times" }, times.map((t) => h("span", {}, t))));
      head.replaceChildren(
        st.has("busTitle") ? h("h3", {}, st.get("busTitle")) : null,
        st.data.route ? para(String(st.data.route).replace(/ - /g, " – ").replace(/\(- /g, "(– ")) : null,
        h("div", { class: "toggles" }, pill(st.get("toPisa"), toCity, () => { toCity = true; draw(); }), pill(st.get("fromPisa"), !toCity, () => { toCity = false; draw(); })),
        h("div", { class: "toggles" }, pill(st.get("monSat"), weekday, () => { weekday = true; draw(); }), pill(st.get("hol"), !weekday, () => { weekday = false; draw(); })));
    };
    const head = h("div", { class: "card" });
    draw();
    const src = st.data.source;
    return [head, box, st.has("validity") ? card("warm", h("p", {}, st.get("validity") + " ",
      src ? h("a", { href: src, target: "_blank", rel: "noopener" }, src.replace(/^https:\/\//, "").replace(/^www\./, "")) : null)) : null];
  }

  function emergencyBody(st) {
    const main = st.data.main || "112";
    const numbers = st.data.numbers || [];
    const own = Array.isArray(st.raw("labels")) ? st.raw("labels") : [];
    const fallback = Array.isArray(st.baseRaw("labels")) ? st.baseRaw("labels") : [];
    const label = (i, c) => ((own[i] || [])[c] || "").trim() || ((fallback[i] || [])[c] || "").trim();
    return [
      callButton(st.get("call112") || main, main, "var(--danger)"),
      st.has("desc112") ? para(st.get("desc112")) : null,
      numbers.length ? h("div", { class: "numbers" }, numbers.map((num, i) => h("div", { class: "num-row" },
        h("div", { class: "grow" }, h("div", { class: "n1" }, label(i, 0) || num), label(i, 1) ? h("div", { class: "n2" }, label(i, 1)) : null),
        h("a", { class: "num-btn", href: tel(num), "aria-label": `${s("call")} ${label(i, 0) || num}` }, prettyShort(num))))) : null,
    ].map((el) => (el && el.classList && el.classList.contains("btn") ? (el.classList.add("big"), el) : el));
  }

  function servicesBody(st) {
    const out = [];
    const intro = st.data.intro;
    if (intro && st.has(intro)) out.push(card("", para(st.get(intro))));
    for (const sv of st.data.services || []) {
      const text = (f) => (sv[f] ? st.get(sv[f]).trim() || null : null);
      const name = text("name") || "";
      const price = sv.price != null && sv.price !== "" ? euro(sv.price) : null;
      const phone = String(sv.phone || "").replace(/[^\d+]/g, "");
      const pdf = mediaId(sv.pdf);
      let request = null;
      if (sv.request === "whatsapp" && phone) {
        const msg = s("serviceRequestMsg").replace("{service}", name);
        request = h("a", { class: "btn", href: `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`, target: "_blank", rel: "noopener",
          style: "background:var(--primary)" }, s("serviceRequest"));
      } else if (sv.request === "call" && phone) request = callButton(`${s("serviceRequest")} · ${prettyPhone(phone)}`, phone);
      out.push(card("",
        photo(sv.photo, st.alt(sv.photo, name), 220),
        name ? h("h3", {}, name) : null,
        price ? h("div", { class: "price" }, [price, text("priceNote")].filter(Boolean).join(" · ")) : null,
        text("desc") ? para(text("desc")) : null,
        text("note") ? card("warm", para(text("note"))) : null,
        pdf ? h("a", { class: "btn outline", href: `https://drive.google.com/file/d/${pdf}/view`, target: "_blank", rel: "noopener" }, icon("documento", 22), s("serviceDoc")) : null,
        request));
    }
    return out;
  }

  function renderNotifications() {
    const all = notices();
    const news = all.filter((n) => !inbox.read[n.id]);
    const old = all.filter((n) => inbox.read[n.id]);
    const sectionTitle = (key) => { const sec = visibleSections().find((x) => x.key === key); return sec ? textOf(sec).title : null; };
    const item = (n, isNew) => {
      const links = (n.sections || []).map((k) => [k, sectionTitle(k)]).filter(([, t]) => t)
        .map(([k, t]) => h("button", { class: "text-btn", onclick: async (e) => { e.stopPropagation(); await markRead(n); location.hash = "#s/" + encodeURIComponent(k); } }, `${s("openSection")}: ${t}`));
      const inside = [
        h("span", { class: "when" }, dateTimeIt(n.createdAt)),
        h("span", { class: "title" }, noticeText(n.title)),
        noticeText(n.body) ? h("span", { class: "body" }, noticeText(n.body)) : null,
        isNew ? h("span", { class: "hint" }, s("notifTap")) : null,
        links,
      ];
      return isNew
        ? h("div", { class: "notice", role: "button", tabindex: "0", onclick: async () => { await markRead(n); render(); },
          onkeydown: async (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); await markRead(n); render(); } } }, inside)
        : h("div", { class: "notice read" }, inside);
    };
    return inner(s("notifications"), [
      h("div", { class: "brand" }, h("img", { src: "img/benarri.png", alt: "" }), h("span", {}, "Benarri")),
      !all.length ? h("p", {}, s("notifEmpty")) : null,
      news.length ? h("h2", { class: "list-head" }, s("notifNew")) : null,
      news.map((n) => item(n, true)),
      old.length ? h("h2", { class: "list-head" }, s("notifRead")) : null,
      old.map((n) => item(n, false)),
    ]);
  }

  // ---------- avvio ----------

  function renderMessage(title, body, withField) {
    const input = withField ? h("input", { type: "url", inputmode: "url", placeholder: s("connectField"), "aria-label": s("connectField") }) : null;
    const err = h("p", { class: "error", role: "alert" });
    app.replaceChildren(h("div", { class: "center-page" },
      h("h1", {}, title), body ? h("p", {}, body) : null,
      input, input ? h("button", { class: "btn", style: "background:var(--primary)", onclick: () => {
        const v = input.value.trim();
        const g = folderFromLink(v) || idFrom(v);
        const st = (/[?&]benarri=([A-Za-z0-9_-]{10,})/.exec(v) || [])[1];
        if (!g) { err.textContent = s("connectInvalid"); return; }
        location.search = "?g=" + g + (st ? "&benarri=" + st : "");
      } }, s("connectButton")) : null,
      err));
  }

  async function loadUi() {
    await Promise.all(LANGS.map(async ([l]) => {
      try { ui[l] = await (await fetch(`i18n/${l}.json`)).json(); } catch (e) { ui[l] = {}; }
    }));
  }

  function initialLang() {
    const langs = languages();
    const saved = store("lang");
    if (saved && langs.includes(saved)) return saved;
    const nav = (navigator.language || "").slice(0, 2).toLowerCase();
    if (langs.includes(nav)) return nav;
    return langs.includes(def()) ? def() : langs[0];
  }

  async function refresh(first) {
    try {
      const r = await syncGuide();
      offline = false;
      if (!r.found) {
        if (!guide) renderMessage(s("connectTitle"), s("connectNotFound"), true);
        return;
      }
      if (first) lang = initialLang();
    } catch (e) {
      offline = true;
      if (!guide) { renderMessage(s("connectTitle"), s("connectFailed"), false); return; }
    }
    await syncStay();
    render();
    if (needsWelcome() && !welcomeOpen) showWelcome();
    else maybePopup();
  }

  async function start() {
    await loadUi();
    const nav = (navigator.language || "").slice(0, 2).toLowerCase();
    lang = ui[nav] && Object.keys(ui[nav]).length ? nav : "it";
    if (!folderId) { renderMessage(s("connectTitle"), s("connectBody"), true); return; }
    if (!API_KEY) { renderMessage("Benarri", "Configurazione mancante (chiave API).", false); return; }
    const cached = store("guide:" + folderId);
    if (cached) {
      guide = cached.guide;
      files = cached.files || {};
      poweredBy = cached.poweredBy !== false;
      lang = initialLang();
      inbox = stayId ? store("stay:" + stayId) : null;
      stay = inbox && inbox.stay ? inbox.stay : null;
      render();
    } else app.replaceChildren(h("div", { class: "spinner", role: "status", "aria-label": s("loading") }));
    await refresh(!cached);
    window.addEventListener("hashchange", () => { closeDialogIfPopup(); render(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
    setInterval(() => { if (!document.hidden) refresh(false); }, POLL_MS);
  }
  function closeDialogIfPopup() { if (!welcomeOpen) closeDialog(); }

  start();
})();
