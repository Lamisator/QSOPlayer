"use strict";
/* QSOPlayer web client: library, chat view (WhatsApp style) and call view. */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const store = {
  get(k, d) { try { const v = localStorage.getItem("qsoplayer." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("qsoplayer." + k, JSON.stringify(v)); } catch (e) {} },
};

const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.1v13.8a1 1 0 0 0 1.5.9l11-6.9a1 1 0 0 0 0-1.7l-11-6.9A1 1 0 0 0 8 5.1Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="2.5" height="14" rx="1"/><path d="M19 6.1v11.8a1 1 0 0 1-1.5.9L9 13a1 1 0 0 1 0-1.8l8.5-5.9A1 1 0 0 1 19 6.1Z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="16.5" y="5" width="2.5" height="14" rx="1"/><path d="M5 6.1v11.8a1 1 0 0 0 1.5.9L15 13a1 1 0 0 0 0-1.8L6.5 5.3A1 1 0 0 0 5 6.1Z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8Z"/></svg>',
  hang: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1a1 1 0 0 1-.56.9 11.5 11.5 0 0 0-2.66 1.85 1 1 0 0 1-1.4 0L.29 13.08a1 1 0 0 1 0-1.41A16.9 16.9 0 0 1 12 7c4.57 0 8.7 1.8 11.71 4.67a1 1 0 0 1 0 1.41l-2.48 2.49a1 1 0 0 1-1.4 0 11.3 11.3 0 0 0-2.67-1.85 1 1 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9Z"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.9 2 11.7c0 2.5 1.2 4.7 3.2 6.3L4.5 21l3.6-1.8c1.2.4 2.5.6 3.9.6 5.5 0 10-3.9 10-8.7S17.5 3 12 3Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/></svg>',
  ticks: '<svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor"><path d="M11.07.65 10.4.12a.38.38 0 0 0-.53.07L4.75 6.93 2.18 4.5a.38.38 0 0 0-.53.01l-.48.5a.38.38 0 0 0 .01.53L4.48 8.7a.38.38 0 0 0 .56-.03l6.1-7.5a.38.38 0 0 0-.07-.52Z"/><path d="m15.07.65-.67-.53a.38.38 0 0 0-.53.07L8.75 6.93l-.9-.85-.77.95 1.43 1.67a.38.38 0 0 0 .56-.03l6.1-7.5a.38.38 0 0 0-.07-.52Z"/></svg>',
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 10v6m-3-3 3-3 3 3" stroke-linecap="round"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 20h14"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-7 8"/></svg>',
  qrz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M19 8v6m-3-3h6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  eject: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 4.5 4.8 13a1 1 0 0 0 .76 1.65h12.88A1 1 0 0 0 19.2 13Z"/><rect x="4.5" y="16.5" width="15" height="3" rx="1"/></svg>',
  boombox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 8V5h10v3"/><rect x="2.5" y="8" width="19" height="12" rx="2"/><circle cx="7.5" cy="14.5" r="2.6"/><circle cx="16.5" cy="14.5" r="2.6"/><path d="M10.5 11h3"/></svg>',
  qsos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/></svg>',
  // the symbols printed on the boombox keys: drawn here, so they look the same on every device (no emoji fonts)
  kRec: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6.5"/></svg>',
  kPlay: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15L19.5 12Z"/></svg>',
  kRew: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.5 5.5v13L2 12Zm10.5 0v13L12.5 12Z"/></svg>',
  kFwd: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.5 5.5v13L22 12ZM2 5.5v13L11.5 12Z"/></svg>',
  kStop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12"/></svg>',
  kEject: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 4 20 13.5H4Zm-8 12h16V20H4Z"/></svg>',
  noise: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h2l2-5 3 11 3-14 3 12 2-4h3"/></svg>',
};

/* ---------- theme ---------- */
(function initTheme() {
  const t = store.get("theme", null);
  if (t) document.documentElement.dataset.theme = t;
})();
function toggleTheme() {
  const r = document.documentElement;
  const dark = r.dataset.theme ? r.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  r.dataset.theme = dark ? "light" : "dark";
  store.set("theme", r.dataset.theme);
}

/* ---------- data ---------- */
const cache = {};
async function api(path, opts) {
  const r = await fetch(path, { cache: "no-store", ...opts });
  if (!r.ok) {
    let body = null;
    try { body = await r.json(); } catch (e) {}
    const err = new Error((body && body.error) || r.statusText);
    Object.assign(err, body || {}, { status: r.status });
    throw err;
  }
  return r.json();
}

/* Where sessions come from: the local QSOPlayer app (Go server on this device), or – when the
   page is served as plain files, e.g. from qsoplayer.dm2lap.com – this browser itself (standalone.js). */
const serverSource = {
  standalone: false,
  info: () => api("api/info"),
  list: () => api("api/sessions"),
  get: id => api("api/sessions/" + encodeURIComponent(id)),
  async open(file, replace) {
    try {
      return await api(`api/sessions?name=${encodeURIComponent(file.name)}${replace ? "&replace=1" : ""}`, { method: "POST", headers: { "X-QSOPlayer": "1" }, body: file });
    } catch (e) { if (e.status === 409) e.exists = true; throw e; }
  },
  qrz: (id, creds) => api(`api/sessions/${encodeURIComponent(id)}/qrz`, { method: "POST", headers: { "X-QSOPlayer": "1", "Content-Type": "application/json" }, body: JSON.stringify(creds) }),
  setImage: (id, pid, blob) => api(`api/sessions/${encodeURIComponent(id)}/parties/${encodeURIComponent(pid)}/image`,
    blob ? { method: "PUT", headers: { "X-QSOPlayer": "1", "Content-Type": "image/jpeg" }, body: blob } : { method: "DELETE", headers: { "X-QSOPlayer": "1" } }),
};
let src = null;
async function source() {
  if (src) return src;
  try {
    const r = await fetch("api/info", { cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) {
      const i = await r.json();
      if (i && i.version && !i.standalone) { serverSource.readOnly = !!i.readOnly; return (src = serverSource); }
    }
  } catch (e) {}
  return (src = QSOLocal);
}

function partyLabel(p) {
  if (!p) return "?";
  if (p.call && p.name) return `${p.call} · ${p.name}`;
  return p.call || p.name || p.id;
}
function initials(p) {
  const s = (p.call || p.name || p.id || "?").replace(/\/.*/, "").replace(/\s.*/, "");
  return s.length > 4 ? s.slice(-4) : s;
}
function avatar(p, cls = "") {
  if (!p) return `<div class="av ${cls}"></div>`;
  if (p.imageUrl) return `<div class="av ${cls}" style="background-image:url('${esc(p.imageUrl)}')" role="img" aria-label="${esc(partyLabel(p))}"></div>`;
  const bg = p.kind === "noise" || p.kind === "monitor" ? "#8696a0" : p.color;
  return `<div class="av ${cls}" style="background-color:${esc(bg)}">${esc(initials(p))}</div>`;
}
const ALL_AV = `<div class="av" style="background-color:var(--accent)">ALLE</div>`;

/* Turns the API session into chats: index 0 = all QSOs, then one per QSO. */
function prepare(s) {
  const parties = Object.fromEntries(s.parties.map(p => [p.id, p]));
  const qIndex = Object.fromEntries(s.qsos.map((q, i) => [q.id, i]));
  const msgs = s.transmissions.map((t, i) => {
    const p = parties[t.party];
    return {
      id: t.id, n: i, qso: qIndex[t.qso], party: p,
      t: (t.start || "").slice(11, 19),
      side: p.side === "home" ? "out" : "in",
      heard: p.kind === "monitor", noise: p.kind === "noise",
      text: t.text || "", uncertain: !!t.uncertain,
      dur: t.duration || 0, peaks: t.peaks && t.peaks.length ? t.peaks : null,
      freq: t.frequency || 0, mode: t.mode || "", dir: t.direction || "",
      src: t.audioUrl || "", file: (t.audio || "").split("/").pop(),
    };
  });
  const chats = s.qsos.map((q, i) => {
    const qp = (q.parties || []).map(id => parties[id]).filter(Boolean);
    const lead = qp.find(p => p.side === "remote") || qp[0] ||
      { id: q.title, call: q.title.split(" ")[0], color: colorFor(q.title), kind: "station" };
    const cm = msgs.filter(m => m.qso === i);
    return { title: q.title, subtitle: q.subtitle || "", notes: q.notes || "", lead, qso: i, msgs: cm, rig: mainRig(cm, q) };
  }).filter(c => c.msgs.length);
  chats.unshift({ title: "Alle QSOs", subtitle: "Gesamter Mitschnitt in zeitlicher Reihenfolge", all: true, msgs, rig: null,
    bands: [...new Set(msgs.map(m => band(m.freq)).filter(Boolean))] });
  // chat index per qso (QSOs without transmissions are dropped above)
  const chatOfQso = {};
  chats.forEach((c, i) => { if (!c.all) chatOfQso[c.qso] = i; });
  return { s, parties, chats, chatOfQso, qsoTitle: q => s.qsos[q] ? `${s.qsos[q].title}${s.qsos[q].subtitle ? " · " + s.qsos[q].subtitle : ""}` : "" };
}
const PALETTE = ["#e542a3","#1f7aec","#d4793a","#7e55d3","#02a698","#c13d3d","#6b9e1f","#b5609a","#3b8fb5","#a37b1a","#5f66cd","#d1477a"];
function colorFor(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }

/* ---------- rig data ---------- */
const BANDS = [[1.81e6, 2e6, "160 m"], [3.5e6, 3.8e6, "80 m"], [5.35e6, 5.37e6, "60 m"], [7e6, 7.2e6, "40 m"], [10.1e6, 10.15e6, "30 m"],
  [14e6, 14.35e6, "20 m"], [18.068e6, 18.168e6, "17 m"], [21e6, 21.45e6, "15 m"], [24.89e6, 24.99e6, "12 m"], [26.965e6, 27.405e6, "CB"],
  [28e6, 29.7e6, "10 m"], [50e6, 54e6, "6 m"], [70e6, 70.5e6, "4 m"], [144e6, 148e6, "2 m"], [430e6, 440e6, "70 cm"],
  [1240e6, 1300e6, "23 cm"], [2300e6, 2450e6, "13 cm"], [10e9, 10.5e9, "3 cm"]];
function band(hz) { const b = BANDS.find(([lo, hi]) => hz >= lo && hz <= hi); return b ? b[2] : ""; }
/* 144233000 -> "144,233 MHz", 432224500 -> "432,2245 MHz" */
function qrg(hz) {
  if (!hz) return "";
  let mhz = (hz / 1e6).toFixed(6).replace(/0+$/, "");
  const [a, b = ""] = mhz.split(".");
  return `${a},${b.padEnd(3, "0")} MHz`;
}
function rig(x, withBand) {
  const parts = [qrg(x.freq), x.mode].filter(Boolean);
  if (withBand && band(x.freq)) parts.unshift(band(x.freq));
  return parts.join(" · ");
}
const sameRig = (a, b) => a && b && a.freq === b.freq && a.mode === b.mode;

/* the frequency/mode most of a chat's transmissions were on (falls back to the QSO's own) */
function mainRig(cm, q) {
  const n = {};
  let best = null;
  for (const m of cm) if (m.freq || m.mode) { const k = m.freq + "|" + m.mode; n[k] = (n[k] || 0) + 1; if (!best || n[k] > n[best.freq + "|" + best.mode]) best = m; }
  if (best) return { freq: best.freq, mode: best.mode };
  return q && (q.frequency || q.mode) ? { freq: q.frequency || 0, mode: (q.mode || "").toUpperCase() } : null;
}

async function getSession(id) {
  if (!cache[id]) cache[id] = source().then(s => s.get(id, (n, total) => {
    const el = document.getElementById("loading");
    if (el) el.textContent = `Lade Aufnahmen … ${n} von ${total}`;
  })).then(prepare).catch(e => { delete cache[id]; throw e; });
  return cache[id];
}

/* ---------- waveforms for audio without stored peaks (Opus, MP3 …): decoded in the browser ---------- */
const PEAK_BARS = 40;
async function decodePeaks(m) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx || !m.src || m.peaks || m.noDecode) return false;
  try {
    const data = await (await fetch(m.src)).arrayBuffer();
    const ctx = new Ctx(1, 1, 44100);
    const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(data, res, rej); if (p && p.then) p.then(res, rej); });
    const ch = ab.getChannelData(0), rms = [];
    for (let i = 0; i < PEAK_BARS; i++) {
      const a = Math.floor(i * ch.length / PEAK_BARS), b = Math.max(a + 1, Math.floor((i + 1) * ch.length / PEAK_BARS));
      let sum = 0;
      for (let j = a; j < b && j < ch.length; j++) sum += ch[j] * ch[j];
      rms.push(Math.sqrt(sum / (b - a)));
    }
    const max = Math.max(...rms) || 1;
    m.peaks = rms.map(x => Math.round(x / max * 100));
    if (!m.dur) m.dur = ab.duration;
    return true;
  } catch (e) {
    m.noDecode = true; // the browser cannot decode this format – keep the placeholder bars
    return false;
  }
}
const placeholderPeaks = n => Array.from({ length: PEAK_BARS }, (_, i) => 30 + 25 * Math.sin(i * 1.7 + n));
const barsHTML = m => (m.peaks || placeholderPeaks(m.n)).map(p => `<i style="height:${Math.max(10, p)}%"></i>`).join("");

/* ---------- player (shared by both views) ---------- */
const player = {
  audio: new Audio(),
  list: [], idx: -1, chain: false, skipNoise: false,
  subs: new Set(),
  ctx: null, analyser: null, buf: null,
  emit(type) { for (const f of this.subs) f(type); },
  load(list) { this.stop(); this.list = list; },
  playing() { return this.idx >= 0 && !this.audio.paused; },
  play(k, frac = 0) {
    if (k < 0 || k >= this.list.length) { this.stop(); return; }
    this.idx = k;
    const m = this.list[k];
    this.ensureAnalyser();
    if (!m.src) { this.emit("change"); if (this.chain) setTimeout(() => this.idx === k && this.advance(), Math.max(800, m.dur * 1000)); return; }
    this.audio.src = m.src;
    this.audio.playbackRate = store.get("rate", 1);
    this.audio.onloadedmetadata = () => { if (frac && isFinite(this.audio.duration)) this.audio.currentTime = frac * this.audio.duration; };
    this.audio.play().catch(() => this.emit("blocked"));
    this.emit("change");
  },
  toggle() {
    if (this.idx < 0) { this.play(0); return; }
    if (this.audio.paused) this.audio.play().catch(() => this.emit("blocked")); else this.audio.pause();
    this.emit("change");
  },
  stop() { this.audio.pause(); this.idx = -1; this.chain = false; this.emit("change"); },
  nextIndex(k, dir) {
    let j = k + dir;
    while (this.skipNoise && j >= 0 && j < this.list.length && this.list[j].noise) j += dir;
    return j;
  },
  advance() {
    const j = this.nextIndex(this.idx, 1);
    if (j >= this.list.length) { this.stop(); this.emit("end"); } else this.play(j);
  },
  seek(frac) { if (this.idx >= 0 && isFinite(this.audio.duration)) this.audio.currentTime = frac * this.audio.duration; },
  ensureAnalyser() {
    if (this.ctx || !window.AudioContext) return;
    try {
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaElementSource(this.audio);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      src.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.buf = new Float32Array(this.analyser.fftSize);
    } catch (e) { this.ctx = null; this.analyser = null; }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  },
  level() {
    if (!this.analyser || this.audio.paused) return 0;
    if (this.ctx.state === "suspended") this.ctx.resume();
    this.analyser.getFloatTimeDomainData(this.buf);
    let s = 0; for (const v of this.buf) s += v * v;
    return Math.min(1, Math.sqrt(s / this.buf.length) * 4);
  },
};
player.audio.preload = "auto";
player.audio.addEventListener("timeupdate", () => player.emit("time"));
player.audio.addEventListener("pause", () => player.emit("change"));
player.audio.addEventListener("play", () => player.emit("change"));
player.audio.addEventListener("ended", () => { if (player.chain) player.advance(); else { player.idx = -1; player.emit("change"); } });
player.audio.addEventListener("error", () => { if (player.idx >= 0 && player.chain) setTimeout(() => player.advance(), 300); });

/* ---------- router ---------- */
const root = document.getElementById("root");
let view = null; // {name, cleanup}

function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
window.addEventListener("hashchange", route);
async function route() {
  closeBoombox();
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  if (view && view.cleanup) view.cleanup();
  view = null;
  try {
    if (parts[0] === "s" && parts[1]) {
      if (!cache[parts[1]]) root.innerHTML = `<div class="app"><div class="empty"><div><b>${esc(parts[1])}</b><br><span id="loading">Lade …</span></div></div></div>`;
      const data = await getSession(parts[1]);
      const mode = parts[2] || "call";
      const fresh = !tape || tape.sid !== parts[1]; // no cassette of this QSO in the deck yet
      tape = { sid: parts[1], title: data.s.title, sub: tapeLabel(data.s.date, data.s.qsos.length, data.s.transmissions.reduce((a, t) => a + (t.duration || 0), 0)) };
      const ci = Math.min(Math.max(+parts[3] || 0, 0), data.chats.length - 1);
      if (mode === "call") {
        let box = !classicCall;
        if (box) box = (await boomboxReady()) && Boombox.ok();
        renderCall(parts[1], data, ci, parts[4] !== undefined ? +parts[4] : null, { box, fresh });
      }
      else renderChat(parts[1], data, ci, parts[4] !== undefined ? +parts[4] : null);
    } else {
      await renderLibrary();
    }
  } catch (e) {
    root.innerHTML = `<div class="app"><div class="empty">Fehler: ${esc(e.message)}<br><br><a href="#/">Zur Übersicht</a></div></div>`;
  }
}

/* ---------- library ---------- */
/* the 3D boombox pops up while a cassette goes in or comes out (boombox.js is a module and may
   arrive after this script) */
// the call always opens as the boombox; the classic look only when chosen with the skin button, until the page is reloaded
let classicCall = false;
let tape = null; // the cassette in the deck: the QSO that is open, ejected when going back to the start page
const tapeLabel = (date, qsos, dur) => [date, qsos ? qsos + " QSOs" : "", dur ? fmt(dur) : ""].filter(Boolean).join(" · ");
const boomboxReady = () => window.Boombox ? Promise.resolve(true) : new Promise(r => {
  document.addEventListener("boombox", () => r(true), { once: true });
  setTimeout(() => r(!!window.Boombox), 8000);
});
function closeBoombox() {
  if (window.Boombox) Boombox.unmount();
  document.querySelectorAll(".boompop").forEach(p => p.remove());
}
async function boomboxPopup(run) {
  if (!window.Boombox || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  closeBoombox();
  const pop = document.createElement("div");
  pop.className = "boompop";
  pop.setAttribute("aria-hidden", "true");
  pop.innerHTML = `<div class="boom" id="boombox"></div>`;
  document.body.appendChild(pop);
  let shown = false;
  try {
    if (!(await Boombox.mount(pop.firstChild)) || !pop.isConnected) return;
    pop.classList.add("open");
    shown = true;
    await run();
  } finally {
    pop.classList.remove("open");
    if (shown) await new Promise(r => setTimeout(r, 250));
    if (pop.isConnected) { Boombox.unmount(); pop.remove(); }
  }
}
// back on the start page: the cassette of the QSO that was open comes out
function ejectTape() {
  if (!tape || !window.Boombox || !$("#libchat")) return;
  const t = tape;
  tape = null;
  boomboxPopup(() => Boombox.eject(t.title, t.sub));
}
document.addEventListener("boombox", ejectTape);

/* [{frequency, mode}, …] -> "2 m · 70 cm · USB" */
function rigSummary(rigs) {
  if (!rigs || !rigs.length) return "";
  const bands = [...new Set(rigs.map(r => band(r.frequency) || qrg(r.frequency)).filter(Boolean))];
  const modes = [...new Set(rigs.map(r => r.mode).filter(Boolean))];
  return [...bands, ...modes].join(" · ");
}
async function renderLibrary() {
  player.load([]);
  document.title = "QSOPlayer";
  const s0 = await source();
  const [list, info] = await Promise.all([s0.list(), s0.info().catch(() => ({ readOnly: true }))]);
  const ext = info.extension || ".qsop";
  const local = !!s0.standalone;
  const intro = local
    ? `Als Chat lesen oder im Player abspielen. <b>Alles läuft in deinem Browser</b>: ${esc(ext)}-Dateien werden nur auf diesem Gerät geöffnet und gespeichert, nichts wird hochgeladen. Eine ${esc(ext)}-Datei hierher ziehen oder öffnen.`
    : `Als Chat lesen oder im Player abspielen.${info.readOnly ? "" : ` Eine <b>${esc(ext)}</b>-Datei hierher ziehen, um sie zu öffnen.`}`;
  root.innerHTML = `<div class="app open"><div class="chat" id="libchat"><div class="chat-head">
      <div class="av" style="background-color:var(--accent)"><img src="icon.svg" alt="" width="40" height="40"></div>
      <div class="t"><b>QSOPlayer</b><span>${list.length} Mitschnitt${list.length === 1 ? "" : "e"}${local ? " · im Browser" : info.version ? " · v" + esc(info.version) : ""}</span></div>
      ${info.readOnly ? "" : `<label class="pill" title="${ext}-Datei öffnen">${ICON.open}<span>Öffnen</span><input type="file" id="file" accept="${ext}" hidden></label>`}
      <button class="iconbtn" id="theme" title="Hell/Dunkel">${ICON.moon}</button></div>
    <div class="libwrap"><div class="lib">
      <h2>Kassetten</h2><p class="sub">${intro}</p>
      <div class="notice" id="notice" hidden></div>
      ${list.length ? list.map(s => `
        <div class="card">
          <div class="av" style="background-color:${esc(colorFor(s.id))}">${esc((s.event || s.title).replace(/[^A-ZÄÖÜ0-9]/g, "").slice(0, 4) || "QSO")}</div>
          <div class="meta"><b>${esc(s.title)}</b>
            <span>${esc([s.date, s.qsos + " QSOs", s.transmissions + " Durchgänge", fmt(s.duration), rigSummary(s.rigs)].filter(Boolean).join(" · "))}${s.packaged ? " · " + ext + "-Datei" : ""}${s.size ? ` · ${(s.size / 1e6).toFixed(0)} MB` : ""}</span>
            ${s.errors ? `<div class="err">${esc(s.errors.join("; "))}</div>` : ""}</div>
          ${s.errors ? "" : `<div class="acts">
            ${info.readOnly ? "" : `<button class="iconbtn" data-st="${esc(s.id)}" title="Stationen und ihre Bilder">${ICON.image}</button>
            <button class="iconbtn" data-qrz="${esc(s.id)}" title="Namen und Bilder von QRZ.com ergänzen">${ICON.qrz}</button>`}
            ${local ? `<button class="iconbtn" data-dl="${esc(s.id)}" title="Als ${ext}-Datei speichern">${ICON.download}</button>
                       <button class="iconbtn" data-rm="${esc(s.id)}" title="Aus diesem Browser entfernen">${ICON.trash}</button>`
                    : `<a class="iconbtn" href="api/sessions/${encodeURIComponent(s.id)}/package" download="${esc(s.id + ext)}" title="Als eine ${ext}-Datei herunterladen">${ICON.download}</a>`}
            <a class="pill ghost" href="#/s/${encodeURIComponent(s.id)}/chat/0">${ICON.chat}<span>Chat</span></a>
            <a class="pill" href="#/s/${encodeURIComponent(s.id)}/call/0">${ICON.play}<span>Player</span></a></div>`}
        </div>`).join("") : `<div class="card"><div class="meta"><b>Noch keine Mitschnitte</b><span>${local ? `Öffne eine ${ext}-Datei oder zieh sie hierher – sie bleibt auf diesem Gerät.` : `Lege Sitzungsordner (mit session.json) oder ${ext}-Dateien in den Bibliotheksordner${info.readOnly ? "" : " oder öffne eine " + ext + "-Datei"}.`}</span></div></div>`}
    </div></div><div class="drop" id="drop" hidden><div>${ICON.open}<b>${ext}-Datei loslassen zum Öffnen</b></div></div></div></div>`;
  $("#theme").onclick = toggleTheme;
  ejectTape();
  if (window.Boombox) Boombox.preload();
  let busy = false;
  // a QSO is opened: the boombox pops up, its cassette goes in, PLAY is pressed, then the QSO opens
  const playTape = async (id, href) => {
    if (busy) return;
    if (/\/call\//.test(href) && !classicCall) { go(href); return; }
    busy = true;
    const s = list.find(x => x.id === id) || (await s0.list().catch(() => [])).find(x => x.id === id) || { title: id };
    try { await boomboxPopup(() => Boombox.insertAndPlay(s.title, tapeLabel(s.date, s.qsos, s.duration))); }
    finally { busy = false; go(href); }
  };
  $("#libchat").addEventListener("click", e => {
    const a = e.target.closest('a[href^="#/s/"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    playTape(decodeURIComponent(a.getAttribute("href").split("/")[2]), a.getAttribute("href"));
  });
  if (info.readOnly) return;

  const notice = (msg, bad) => { const n = $("#notice"); n.hidden = false; n.className = "notice" + (bad ? " bad" : ""); n.innerHTML = msg; };
  async function upload(file, replace) {
    if (!file.name.toLowerCase().endsWith(ext)) { notice(`Nur ${esc(ext)}-Dateien können geöffnet werden.`, true); return; }
    notice(`Öffne <b>${esc(file.name)}</b> (${(file.size / 1e6).toFixed(1)} MB) …`);
    let res;
    try {
      res = await s0.open(file, replace);
    } catch (e) {
      if (e.exists) {
        if (confirm(`„${e.id}“ gibt es schon. Ersetzen?`)) return upload(file, true);
        notice("Nicht geöffnet – gibt es schon.", true); return;
      }
      notice(`<b>${esc(file.name)}</b> ist keine gültige ${esc(ext)}-Datei: ${esc(e.message)}${e.problems && e.problems.length ? "<ul>" + e.problems.slice(0, 8).map(p => `<li>${esc(p)}</li>`).join("") + "</ul>" : ""}`, true);
      return;
    }
    delete cache[res.id];
    $("#notice").hidden = true;
    playTape(res.id, `#/s/${encodeURIComponent(res.id)}/call/0`);
  }
  $("#file").onchange = e => { const f = e.target.files[0]; if (f) upload(f); e.target.value = ""; };
  const pane = $("#libchat"), drop = $("#drop");
  let depth = 0;
  pane.ondragenter = e => { if ([...e.dataTransfer.types].includes("Files")) { depth++; drop.hidden = false; } };
  pane.ondragleave = () => { if (--depth <= 0) { depth = 0; drop.hidden = true; } };
  pane.ondragover = e => e.preventDefault();
  pane.ondrop = e => { e.preventDefault(); depth = 0; drop.hidden = true; const f = e.dataTransfer.files[0]; if (f) upload(f); };
  pane.onclick = async e => {
    const b = e.target.closest("[data-qrz],[data-dl],[data-rm],[data-st]");
    if (!b) return;
    if (b.dataset.st) stationsDialog(s0, b.dataset.st, renderLibrary);
    else if (b.dataset.qrz) qrzDialog(s0, b.dataset.qrz, list.find(x => x.id === b.dataset.qrz));
    else if (b.dataset.dl) saveLocal(s0, b.dataset.dl);
    else if (b.dataset.rm && confirm("Diesen Mitschnitt aus dem Browser entfernen? Die Datei auf deinem Gerät bleibt, wo sie ist.")) {
      await s0.remove(b.dataset.rm); delete cache[b.dataset.rm]; renderLibrary();
    }
  };
}

async function saveLocal(s0, id) {
  const { blob, name } = await s0.download(id);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* a picture from the device as a square JPEG of at most 640 px (scaled in the browser, nothing is uploaded) */
async function toSquareJPEG(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height), out = Math.min(640, side);
  const c = document.createElement("canvas");
  c.width = c.height = out;
  c.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close && bmp.close();
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("Bild konnte nicht umgewandelt werden"))), "image/jpeg", 0.85));
}

/* station list with their pictures: choose a new one or remove it */
async function stationsDialog(s0, id, onClose) {
  const box = document.createElement("div");
  box.className = "modal";
  box.innerHTML = `<div class="dlg stations"><h3>${ICON.image} Stationen und Bilder</h3><p class="muted" id="st-title"></p>
    <div class="st-list" id="st-list"><div class="muted">Lade …</div></div>
    <p class="hint">${s0.standalone ? "Bilder werden auf diesem Gerät quadratisch zugeschnitten, verkleinert und in die Datei geschrieben – nichts wird hochgeladen." : "Bilder werden quadratisch zugeschnitten, verkleinert und von der QSOPlayer-App auf diesem Gerät in die Sitzung geschrieben."} Speichere die Datei danach mit ⬇, um sie weiterzugeben.</p>
    <div class="btns"><button type="button" class="pill" data-close>Fertig</button></div></div>`;
  document.body.appendChild(box);
  let changed = false;
  const close = () => { box.remove(); if (changed && onClose) onClose(); };
  $("[data-close]", box).onclick = close;
  box.onclick = e => { if (e.target === box) close(); };
  async function draw() {
    delete cache[id];
    const data = await getSession(id);
    $("#st-title", box).textContent = data.s.title;
    const ps = data.s.parties.filter(p => p.kind !== "noise" && p.kind !== "monitor");
    $("#st-list", box).innerHTML = ps.map(p => `<div class="st-row" data-pid="${esc(p.id)}">
        ${avatar(p)}
        <div class="st-meta"><b>${esc(partyLabel(p))}</b><span>${esc(p.fullName || (p.side === "home" ? "eigene Station" : ""))}</span></div>
        <label class="pill ghost" title="Bild wählen">${ICON.image}<span>${p.imageUrl ? "Ändern" : "Bild"}</span><input type="file" accept="image/*" hidden></label>
        ${p.imageUrl ? `<button class="iconbtn" data-del title="Bild entfernen">${ICON.trash}</button>` : ""}
      </div>`).join("");
  }
  async function apply(row, fn) {
    row.classList.add("busy");
    try { await fn(); changed = true; await draw(); }
    catch (err) { row.classList.remove("busy"); alert("Das hat nicht geklappt: " + err.message); }
  }
  $("#st-list", box).onchange = e => {
    const input = e.target.closest("input[type=file]"), row = e.target.closest(".st-row");
    if (!input || !input.files[0]) return;
    const file = input.files[0];
    apply(row, async () => s0.setImage(id, row.dataset.pid, await toSquareJPEG(file)));
  };
  $("#st-list", box).onclick = e => {
    const del = e.target.closest("[data-del]"), row = e.target.closest(".st-row");
    if (del && confirm("Bild dieser Station entfernen?")) apply(row, () => s0.setImage(id, row.dataset.pid, null));
  };
  try { await draw(); } catch (err) { $("#st-list", box).textContent = "Fehler: " + err.message; }
}

/* QRZ enrichment with a login that is used for this run only */
function qrzDialog(s0, id, sum) {
  const local = !!s0.standalone;
  const box = document.createElement("div");
  box.className = "modal";
  box.innerHTML = `<form class="dlg" autocomplete="on">
      <h3>${ICON.qrz} Namen und Bilder von QRZ.com</h3>
      <p class="muted">${esc(sum ? sum.title : id)}</p>
      <label>QRZ-Benutzer (Rufzeichen)<input name="user" autocomplete="username" required autocapitalize="characters"></label>
      <label>QRZ-Passwort<input name="password" type="password" autocomplete="current-password" required></label>
      <label class="chk"><input type="checkbox" name="force"> vorhandene Namen und Bilder ersetzen</label>
      <p class="hint">${local
        ? "Der Login geht <b>direkt von diesem Browser an QRZ.com</b> und wird nicht gespeichert; die Datei wird hier auf dem Gerät ergänzt. Nötig ist ein QRZ-XML-Abo. <b>Bilder:</b> QRZ erlaubt Webseiten nicht, Bilder auszulesen – im Browser kommen deshalb meist nur Namen dazu. Bilder holt die lokale QSOPlayer-App (<code>qsoplayer qrz</code>)."
        : "Der Login geht von dieser QSOPlayer-App auf deinem Gerät an QRZ.com und wird nicht gespeichert. Nötig ist ein QRZ-XML-Abo."}</p>
      <pre class="log" hidden></pre>
      <div class="btns"><button type="button" class="pill ghost" data-close>Schließen</button><button class="pill" type="submit">Ergänzen</button></div>
    </form>`;
  document.body.appendChild(box);
  const form = $("form", box), logEl = $(".log", box);
  const close = () => { box.remove(); renderLibrary(); };
  $("[data-close]", box).onclick = close;
  box.onclick = e => { if (e.target === box) close(); };
  form.user.focus();
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = $("button[type=submit]", form);
    btn.disabled = true; btn.textContent = "Läuft …";
    logEl.hidden = false; logEl.textContent = "";
    const add = m => { logEl.textContent += m + "\n"; logEl.scrollTop = logEl.scrollHeight; };
    try {
      const r = await s0.qrz(id, { user: form.user.value.trim(), password: form.password.value, force: form.force.checked }, add);
      if (!local) r.log.split("\n").filter(Boolean).forEach(add);
      const st = r.stats || {};
      add(`\nFertig: ${st.names || 0} Namen, ${st.pictures || 0} Bilder` + (st["pictures blocked"] ? `, ${st["pictures blocked"]} Bilder von QRZ für Webseiten gesperrt` : "") +
        (st["no name"] ? `, ${st["no name"]} ohne Namen` : "") + (st["no picture"] ? `, ${st["no picture"]} ohne Bild` : "") + ".");
      delete cache[id];
      form.password.value = "";
      btn.textContent = "Fertig";
      if (local) {
        const dl = document.createElement("button");
        dl.type = "button"; dl.className = "pill"; dl.innerHTML = `${ICON.download}<span>Ergänzte Datei speichern</span>`;
        dl.onclick = () => saveLocal(s0, id);
        $(".btns", form).appendChild(dl);
        btn.remove();
      }
    } catch (err) {
      add("Fehler: " + err.message);
      btn.disabled = false; btn.textContent = "Nochmal";
    }
  };
}

/* ---------- chat view ---------- */
function renderChat(sid, data, ci, focusK) {
  document.title = (data.s.title || "QSOPlayer") + " – Chat";
  const base = `#/s/${encodeURIComponent(sid)}`;
  if (!$(".app.chatapp") || root.dataset.sid !== sid) {
    root.dataset.sid = sid;
    root.innerHTML = `<div class="app chatapp" id="app">
      <aside class="side">
        <div class="side-head">
          <a class="iconbtn" href="#/" title="Kassette auswerfen – zurück zur Übersicht">${ICON.eject}</a>
          <h1 title="${esc(data.s.title)}">${esc(data.s.title)}</h1>
          <button class="iconbtn" id="theme" title="Hell/Dunkel">${ICON.moon}</button>
        </div>
        <div class="search"><input id="q" type="search" placeholder="Rufzeichen oder Text suchen"></div>
        <div class="list" id="list"></div>
      </aside>
      <main class="chat" id="chat"></main>
    </div>`;
    $("#theme").onclick = toggleTheme;
    $("#q").oninput = () => renderList();
  }
  const app = $("#app");
  const narrow = matchMedia("(max-width:760px)").matches;
  const showChat = !(narrow && location.hash.split("/").length <= 3 && ci === 0 && focusK === null && !location.hash.includes("/chat/"));
  app.classList.toggle("open", showChat);

  function renderList() {
    const f = $("#q").value.trim().toLowerCase();
    const el = $("#list");
    el.innerHTML = "";
    data.chats.forEach((c, i) => {
      let hit = null;
      if (f && c.all) return;
      if (f) {
        const inTitle = (c.title + " " + c.subtitle).toLowerCase().includes(f);
        hit = c.msgs.find(m => (m.text + " " + partyLabel(m.party)).toLowerCase().includes(f));
        if (!inTitle && !hit) return;
      }
      const last = hit || [...c.msgs].reverse().find(m => m.text && !m.heard && !m.noise) || c.msgs[c.msgs.length - 1];
      const a = document.createElement("a");
      a.className = "item" + (ci === i ? " active" : "");
      a.href = `${base}/chat/${i}`;
      a.innerHTML = (c.all ? ALL_AV : avatar(c.lead)) + `<div class="meta">
        <div class="row"><div class="name">${c.all ? "📌 " : ""}${esc(c.title)}</div><div class="time">${esc(c.msgs[0].t.slice(0, 5))}</div></div>
        ${c.rig && band(c.rig.freq) ? `<div class="bands"><span class="band" title="${esc(rig(c.rig))}">${esc(band(c.rig.freq))} · ${esc(c.rig.mode)}</span></div>` : c.bands && c.bands.length ? `<div class="bands">${c.bands.map(b => `<span class="band">${esc(b)}</span>`).join("")}</div>` : ""}
        <div class="row"><div class="prev">${last.side === "out" ? '<span style="color:var(--tick)">✓✓</span> ' : esc(partyLabel(last.party)) + ": "}🎤 ${esc(last.text || "(unverständlich)")}</div>
        <div class="badge">${c.msgs.length}</div></div></div>`;
      el.appendChild(a);
    });
  }
  renderList();

  const c = data.chats[ci];
  player.load(c.msgs);
  player.skipNoise = false;
  const labels = [...new Set(c.msgs.filter(m => !m.noise).map(m => partyLabel(m.party)))];
  const total = c.msgs.reduce((s, m) => s + m.dur, 0);
  const chat = $("#chat");
  chat.innerHTML = `<div class="chat-head">
      <a class="iconbtn back" href="${base}" title="Zurück">${ICON.back}</a>
      ${c.all ? ALL_AV : avatar(c.lead)}
      <div class="t"><b>${esc(c.title)}</b><span id="sub">${esc(c.all ? `${data.chats.length - 1} QSOs · ${c.msgs.length} Durchgänge` : [c.rig ? rig(c.rig) : "", labels.join(", ")].filter(Boolean).join(" · "))}</span></div>
      ${src && !src.readOnly ? `<button class="iconbtn" id="stations" title="Stationen und ihre Bilder">${ICON.image}</button>` : ""}
      <a class="pill ghost" href="${base}/call/${ci}" title="Im Player abspielen">${ICON.play}<span>Player</span></a>
      <button class="pill" id="pa">${ICON.play}<span>Alle abspielen</span></button>
    </div><div class="msgs" id="msgs"></div>`;
  if ($("#stations")) $("#stations").onclick = () => stationsDialog(src, sid, () => { delete cache[sid]; root.dataset.sid = ""; route(); });
  $("#pa").onclick = () => { if (player.chain && player.playing()) player.stop(); else { player.chain = true; player.play(0); } };

  const box = $("#msgs");
  const day = data.s.date ? new Date(data.s.date + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) : "";
  let h = `<div class="chip">${esc([day, `${c.msgs[0].t.slice(0, 5)}–${c.msgs[c.msgs.length - 1].t.slice(0, 5)}`, c.msgs.length + " Durchgänge", fmt(total)].filter(Boolean).join(" · "))}</div>`;
  if (c.rig) h += `<div class="chip rigchip">📻 ${esc(rig(c.rig, true))}</div>`;
  if (!c.all) {
    const who = [...new Set(c.msgs.map(m => m.party))].filter(p => p.side === "remote" && p.fullName);
    if (who.length) h += `<div class="chip">👤 ${esc(who.map(p => `${p.call || p.id}: ${p.fullName}`).join(" · "))}</div>`;
  }
  if (c.subtitle) h += `<div class="chip">${esc(c.subtitle)}</div>`;
  if (c.notes) h += `<div class="chip">${esc(c.notes)}</div>`;
  let prev = null, lastQso = -1, lastRig = c.rig;
  c.msgs.forEach((m, k) => {
    if (c.all && m.qso !== lastQso) {
      lastQso = m.qso; prev = null;
      h += `<a class="chip qsochip" href="${base}/chat/${data.chatOfQso[m.qso]}" title="Zum Einzel-Chat">📞 ${esc(m.t.slice(0, 5))} · ${esc(data.qsoTitle(m.qso))}</a>`;
    }
    // QSY notice when the rig moves (as WhatsApp shows "changed the group name")
    if ((m.freq || m.mode) && !m.noise) {
      if (lastRig && !sameRig(lastRig, m)) { h += `<div class="chip rigchip">📻 QSY ${esc(m.t.slice(0, 5))} → ${esc(rig(m, true))}</div>`; prev = null; }
      else if (!lastRig && c.all) h += `<div class="chip rigchip">📻 ${esc(rig(m, true))}</div>`;
      lastRig = { freq: m.freq, mode: m.mode };
    }
    const out = m.side === "out";
    const label = partyLabel(m.party);
    const first = label !== prev; prev = label;
    const col = m.heard || m.noise ? "var(--muted)" : m.party.color;
    const long = m.text.length > 420;
    const bars = barsHTML(m);
    h += `<div class="m ${out ? "out" : "in"} ${first ? "first" : ""} ${m.heard ? "heard" : ""}" id="m${k}">
      <div class="b">
        ${first ? `<div class="from" style="color:${esc(col)}"${m.party.fullName ? ` title="${esc(m.party.fullName)}"` : ""}>${m.heard ? "📻 " : ""}${esc(label)}</div>` : ""}
        <div class="voice">
          ${out ? "" : avatar(m.party, "vav")}
          <button class="pp" data-k="${k}" title="Abspielen">${ICON.play}</button>
          <div class="wv">
            <div class="bars${m.peaks ? "" : " est"}" data-k="${k}">${bars}</div>
            <div class="vmeta"><span class="pos">${fmt(m.dur)}</span><span title="${esc(m.file)}">${esc([m.freq ? qrg(m.freq).replace(" MHz", "") : "", m.mode, m.dir.toUpperCase()].filter(Boolean).join(" ") || m.file.replace(/\.[a-z0-9]+$/i, ""))}</span></div>
          </div>
          ${out ? avatar(m.party, "vav") : ""}
        </div>
        <div class="txt ${m.text ? "" : "unclear"} ${long ? "clamp" : ""}">${m.text ? esc(m.text) : "(kein verständlicher Text)"}${m.uncertain ? '<span class="unsure" title="Transkript unsicher">(?)</span>' : ""}</div>
        ${long ? `<button class="more">Mehr anzeigen</button>` : ""}
        <div class="ft"><a class="callbtn" href="${base}/call/${ci}/${k}" title="Ab hier im Player">${ICON.play}</a>${esc(m.t)}${out ? " " + ICON.ticks : ""}</div><div class="clear"></div>
      </div></div>`;
  });
  box.innerHTML = h;

  box.onclick = e => {
    const pp = e.target.closest(".pp");
    if (pp) {
      const k = +pp.dataset.k;
      if (player.idx === k) player.toggle(); else { player.chain = false; player.play(k); }
      return;
    }
    const bars = e.target.closest(".bars");
    if (bars) {
      const k = +bars.dataset.k, r = bars.getBoundingClientRect(), frac = (e.clientX - r.left) / r.width;
      if (player.idx !== k) { player.chain = false; player.play(k, frac); } else player.seek(frac);
      return;
    }
    const more = e.target.closest(".more");
    if (more) {
      const t = more.previousElementSibling;
      t.classList.toggle("clamp");
      more.textContent = t.classList.contains("clamp") ? "Mehr anzeigen" : "Weniger";
    }
  };

  let shown = -1;
  function paint(type) {
    if (type === "time") {
      if (player.idx < 0 || !player.audio.duration) return;
      const bars = $$(`.bars[data-k="${player.idx}"] i`, box);
      const n = Math.round(player.audio.currentTime / player.audio.duration * bars.length);
      bars.forEach((b, i) => b.classList.toggle("on", i < n));
      const pos = $(`#m${player.idx} .pos`, box);
      if (pos) pos.textContent = fmt(player.audio.currentTime);
      return;
    }
    if (shown >= 0 && shown !== player.idx) {
      const m = $(`#m${shown}`, box);
      if (m) {
        m.classList.remove("playing");
        $(".pp", m).innerHTML = ICON.play;
        $$(".bars i", m).forEach(i => i.classList.remove("on"));
        $(".pos", m).textContent = fmt(c.msgs[shown].dur);
      }
    }
    shown = player.idx;
    if (shown >= 0) {
      const m = $(`#m${shown}`, box);
      const on = !player.audio.paused;
      if (m) {
        m.classList.toggle("playing", on);
        $(".pp", m).innerHTML = on ? ICON.pause : ICON.play;
        if (player.chain && type === "change") m.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
      if (c.all) $("#sub").textContent = "▶ " + data.qsoTitle(c.msgs[shown].qso);
    }
    $("#pa span").textContent = player.chain && player.playing() ? "Stopp" : "Alle abspielen";
    $("#pa").firstChild.outerHTML = player.chain && player.playing() ? ICON.pause : ICON.play;
  }
  player.subs.add(paint);

  // clips without a stored waveform: decode them one after another and redraw their bars
  let alive = true;
  (async () => {
    for (const [k, m] of c.msgs.entries()) {
      if (!alive) return;
      if (m.peaks || !m.src) continue;
      if (!(await decodePeaks(m)) || !alive) continue;
      const bars = $(`.bars[data-k="${k}"]`, box);
      if (bars) { bars.innerHTML = barsHTML(m); bars.classList.remove("est"); }
      const pos = $(`#m${k} .pos`, box);
      if (pos && player.idx !== k) pos.textContent = fmt(m.dur);
    }
  })();
  if (focusK !== null && $(`#m${focusK}`, box)) {
    const m = $(`#m${focusK}`, box);
    m.scrollIntoView({ block: "center" });
    m.classList.add("playing");
    setTimeout(() => player.idx !== focusK && m.classList.remove("playing"), 1800);
  }
  $(".item.active")?.scrollIntoView({ block: "nearest" });
  view = { name: "chat", cleanup() { alive = false; player.subs.delete(paint); player.stop(); } };
}

/* ---------- call view ---------- */
/* overlay boxes on the upright boombox, in model units (Boombox.FRAME fills the .bx element) */
function bxAt(x0, y0, x1, y1) {
  const F = Boombox.FRAME, w = F.x1 - F.x0, h = F.y1 - F.y0, pc = v => (v * 100).toFixed(3) + "%";
  return `left:${pc((x0 - F.x0) / w)};top:${pc((F.y1 - y1) / h)};width:${pc((x1 - x0) / w)};height:${pc((y1 - y0) / h)}`;
}
function boxCallHTML(c, base, ci, total, segsHTML) {
  const keys = [["tochat", ICON.kRec, "Chat-Ansicht"], ["play", ICON.kPlay, "Abspielen/Pause (Leertaste)"], ["prev", ICON.kRew, "Vorheriger Durchgang (←)"],
    ["next", ICON.kFwd, "Nächster Durchgang (→)"], ["stop", ICON.kStop, "Stopp"], ["hang", ICON.kEject, "Kassette auswerfen – zurück zur Übersicht (Esc)"]];
  return `<div class="call box" id="call">
    <div class="bg" id="bg"></div>
    <div class="bx-wrap"><div class="bx" id="stage">
      <div class="bx-gl" id="boombox"></div>
      <div class="bx-ui">
        <a class="bx-icon" style="${bxAt(-0.80, 0.465, -0.70, 0.565)}" href="${base}/chat/${ci}" title="Zur Chat-Ansicht" aria-label="Zur Chat-Ansicht">${ICON.chat}</a>
        <div class="bx-title" style="${bxAt(-0.54, 0.44, 0.54, 0.59)}"><b id="ctitle"></b><span id="csub"></span></div>
        <button class="bx-icon" id="qsos" style="${bxAt(0.575, 0.465, 0.675, 0.565)}" title="QSO wählen (Q)" aria-label="QSO wählen">${ICON.qsos}</button>
        <button class="bx-icon" id="skin" style="${bxAt(0.70, 0.465, 0.80, 0.565)}" title="Klassische Ansicht">${ICON.phone}</button>
        ${keys.map(([id, sym, tip], i) => `<button class="bx-key k${i}" id="${id}" style="${bxAt(Boombox.KEYS[i] - 0.06, 0.373, Boombox.KEYS[i] + 0.06, 0.47)}" title="${tip}" aria-label="${tip}"><span>${sym}</span></button>`).join("")}
        <button class="bx-knob" id="rate" style="${bxAt(-0.815, 0.195, -0.68, 0.267)}" title="Geschwindigkeit"></button>
        <button class="bx-knob toggle" id="noise" style="${bxAt(0.68, 0.195, 0.815, 0.267)}" title="Rauschen überspringen">${ICON.noise}</button>
        <div class="bx-dial" id="dial" style="${bxAt(-0.352, 0.15, 0.352, 0.287)}" title="QSO wählen" role="button" tabindex="0">
          <div class="scale"></div><div class="needle" id="needle"></div>
          <div class="l1"><span id="rig"></span><span class="dir" id="dir"></span><span class="clock" id="clock"></span></div>
          <div class="l2"><b id="wname"></b><span id="wmeta"></span></div>
          <div class="l3"><span class="state" id="state"></span></div>
        </div>
        <div class="bx-deck" id="big" style="${bxAt(-0.256, -0.384, 0.256, 0.058)}" title="Abspielen/Pause"><div class="ring" id="r1"></div><div class="ring r2" id="r2"></div><div id="bigav"></div><i class="glass"></i></div>
        <div class="bx-lcd" style="${bxAt(-0.25, -0.505, 0.25, -0.428)}"><span id="elapsed">0:00</span><span>/ ${fmt(total)}</span></div>
        <div class="timeline" id="tl" style="${bxAt(-0.86, -0.604, 0.86, -0.548)}">${segsHTML}<div class="head" id="tlhead"></div></div>
      </div>
    </div></div>
    <div class="bx-below">
      <div class="caption" id="cap" aria-live="polite"></div>
      <div class="cap-meta" id="capmeta"></div>
      <div class="strip" id="strip"></div>
    </div>
  </div>`;
}

/* opt.box: the boombox look (always, unless classicCall); opt.fresh: the cassette still has to go into the deck */
function renderCall(sid, data, ci, startK, opt = {}) {
  const box = !!opt.box;
  const c = data.chats[ci];
  const base = `#/s/${encodeURIComponent(sid)}`;
  document.title = c.title + " – Player";
  root.dataset.sid = "";
  player.load(c.msgs);
  player.skipNoise = store.get("skipNoise", true);
  player.chain = true;

  const total = c.msgs.reduce((s, m) => s + m.dur, 0);
  const offsets = []; c.msgs.reduce((s, m, i) => (offsets[i] = s, s + m.dur), 0);
  const rates = [1, 1.25, 1.5, 2];

  const segsHTML = c.msgs.map((m, i) => `<i data-i="${i}" style="flex:${Math.max(m.dur, .3)} 1 0;background:${esc(m.noise ? "#55646c" : m.party.color)}" title="${esc(m.t + " · " + partyLabel(m.party))}"></i>`).join("");
  root.innerHTML = box ? boxCallHTML(c, base, ci, total, segsHTML) : `<div class="call" id="call">
    <div class="bg" id="bg"></div>
    <div class="call-top">
      <a class="iconbtn" href="${base}/chat/${ci}" title="Zum Chat">${ICON.back}</a>
      <div class="t"><b id="ctitle"></b><span id="csub"></span></div>
      <button class="iconbtn" id="theme" title="Hell/Dunkel" hidden>${ICON.moon}</button>
      <button class="iconbtn" id="skin" title="Boombox-Ansicht">${ICON.boombox}</button>
      <a class="pill eject" href="#/" title="Kassette auswerfen – zurück zur Übersicht">${ICON.eject}<span>Auswerfen</span></a>
    </div>
    <div class="enc" id="rigline">📻 <span id="rig"></span><span class="dir" id="dir"></span></div>
    <div class="stage" id="stage">
      <div class="big" id="big"><div class="ring" id="r1"></div><div class="ring r2" id="r2"></div><div id="bigav"></div></div>
      <div class="who"><b id="wname"></b><span id="wmeta"></span></div>
      <div class="state" id="state"></div>
      <div class="caption" id="cap" aria-live="polite"></div>
      <div class="cap-meta" id="capmeta"></div>
    </div>
    <div class="strip" id="strip"></div>
    <div class="timeline" id="tl">${segsHTML}<div class="head" id="tlhead"></div></div>
    <div class="tlmeta"><span id="elapsed">0:00</span><span id="clock"></span><span>${fmt(total)}</span></div>
    <div class="controls">
      <button class="cbtn small" id="rate" data-tip="Geschwindigkeit"></button>
      <button class="cbtn" id="prev" data-tip="Vorheriger Durchgang (←)">${ICON.prev}</button>
      <button class="cbtn main" id="play" data-tip="Abspielen/Pause (Leertaste)">${ICON.play}</button>
      <button class="cbtn" id="next" data-tip="Nächster Durchgang (→)">${ICON.next}</button>
      <button class="cbtn small toggle" id="noise" data-tip="Rauschen überspringen">${ICON.noise}</button>
      <a class="cbtn" id="tochat" href="${base}/chat/${ci}" data-tip="Chat-Ansicht">${ICON.chat}</a>
      <button class="cbtn hang" id="hang" data-tip="Auflegen (Esc)">${ICON.hang}</button>
    </div>
  </div>`;

  const el = id => document.getElementById(id);
  const segs = $$("#tl i");
  let cur = -1, words = [], strip = null;

  function setRate(r) { store.set("rate", r); player.audio.playbackRate = r; el("rate").textContent = r + "×"; }
  setRate(store.get("rate", 1));
  el("rate").onclick = () => setRate(rates[(rates.indexOf(store.get("rate", 1)) + 1) % rates.length]);
  el("noise").classList.toggle("on", player.skipNoise);
  el("noise").onclick = () => { player.skipNoise = !player.skipNoise; store.set("skipNoise", player.skipNoise); el("noise").classList.toggle("on", player.skipNoise); };
  el("play").onclick = () => { player.chain = true; if (player.idx < 0) player.play(cur >= 0 ? cur : first()); else player.toggle(); };
  el("prev").onclick = () => step(-1);
  el("next").onclick = () => step(1);
  el("hang").onclick = () => { player.stop(); go(`${base}/chat/${ci}${cur >= 0 ? "/" + cur : ""}`); };
  el("tochat").onclick = e => { e.preventDefault(); player.stop(); go(`${base}/chat/${ci}${cur >= 0 ? "/" + cur : ""}`); };
  el("skin").onclick = () => { classicCall = box; route(); };
  let ready = !box, ejecting = false;
  if (box) {
    // the keys of the boombox: they go down (the 3D key and its label), PLAY stays down while the tape runs
    const tap = (id, i, f) => {
      const b = el(id), h = b.onclick;
      b.onclick = e => {
        if (!ready || ejecting) return;
        if (i !== 1) { b.classList.add("down"); setTimeout(() => b.classList.remove("down"), 170); }
        Boombox.tapKey(i);
        (f || h)(e);
      };
    };
    tap("tochat", 0); tap("play", 1); tap("prev", 2); tap("next", 3);
    tap("stop", 4, () => { if (player.playing()) player.audio.pause(); });
    el("big").onclick = () => el("play").click();
    el("qsos").onclick = () => { if (ready && !ejecting) openPicker(); };
    el("dial").onclick = el("qsos").onclick;
    el("dial").onkeydown = e => { if (e.key === "Enter") el("qsos").onclick(); };
    el("hang").onclick = async () => {
      if (!ready || ejecting) return;
      ejecting = true;
      const running = player.playing();
      el("call").classList.add("ejecting");
      // the tape runs on until STOP clicks (a second), then the cassette comes out
      if (running) setTimeout(() => player.audio.pause(), 1000 * (Boombox.slow || 1)); else player.audio.pause();
      await Boombox.eject(tape ? tape.title : c.title, tape ? tape.sub : "", { running });
      if (view !== thisView) return;
      tape = null;
      go("#/");
    };
  }
  el("tl").onclick = e => {
    const r = el("tl").getBoundingClientRect();
    const t = (e.clientX - r.left) / r.width * total;
    let i = offsets.findIndex((o, j) => t >= o && t < o + c.msgs[j].dur);
    if (i < 0) i = c.msgs.length - 1;
    player.chain = true;
    player.play(i, (t - offsets[i]) / (c.msgs[i].dur || 1));
  };
  // the QSO selector: a list of all QSOs of the session as a popup; picking one jumps there and closes it
  let picker = null;
  function closePicker() { if (picker) { picker.remove(); picker = null; } }
  function openPicker() {
    if (picker) return;
    const curQso = c.msgs[cur]?.qso;
    const qchats = data.chats.map((x, i) => [x, i]).filter(([x]) => !x.all);
    picker = document.createElement("div");
    picker.className = "qsopick";
    picker.innerHTML = `<div class="qp-box" role="dialog" aria-modal="true" aria-label="QSO wählen">
      <div class="qp-head"><b>QSO wählen</b><span>${qchats.length} QSOs · ${esc(data.s.title)}</span><button class="qp-x" title="Schließen (Esc)" aria-label="Schließen">×</button></div>
      <div class="qp-list">${qchats.map(([x, i]) => {
        const d = x.msgs.reduce((a, m) => a + m.dur, 0);
        return `<button class="qp-row${x.qso === curQso ? " on" : ""}" data-q="${x.qso}" data-ci="${i}">${avatar(x.lead)}
          <span class="qp-t"><b>${esc(x.title)}</b><small>${esc(x.subtitle || "")}</small></span>
          <span class="qp-m"><b>${esc(x.msgs[0].t.slice(0, 5))}</b><small>${esc([x.rig ? band(x.rig.freq) : "", fmt(d)].filter(Boolean).join(" · "))}</small></span></button>`;
      }).join("")}</div></div>`;
    document.body.appendChild(picker);
    picker.onclick = e => {
      if (e.target === picker || e.target.closest(".qp-x")) { closePicker(); return; }
      const r = e.target.closest(".qp-row");
      if (r) pickQso(+r.dataset.q, +r.dataset.ci);
    };
    const on = $(".qp-row.on", picker) || $(".qp-row", picker);
    if (on) { // only the list scrolls, never the boombox behind it
      const list = $(".qp-list", picker);
      list.scrollTop = on.offsetTop - list.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
      on.focus({ preventScroll: true });
    }
  }
  function pickQso(q, qci) {
    closePicker();
    player.chain = true;
    if (c.all || qci === ci) {
      // the QSO is on this tape: wind to its first over and play
      let k = c.msgs.findIndex(m => m.qso === q);
      while (player.skipNoise && c.msgs[k + 1]?.qso === q && c.msgs[k].noise) k++;
      if (k >= 0) player.play(k);
    } else { player.stop(); go(`${base}/call/${qci}`); }
  }
  function first() { let k = 0; while (player.skipNoise && k < c.msgs.length - 1 && c.msgs[k].noise) k++; return k; }
  function step(d) {
    const from = cur >= 0 ? cur : 0;
    const j = player.nextIndex(from, d);
    if (j >= 0 && j < c.msgs.length) { player.chain = true; if (player.playing() || player.idx >= 0) player.play(j); else show(j); }
  }

  function buildStrip(m) {
    const ids = new Set();
    const qsoMsgs = c.msgs.filter(x => x.qso === m.qso);
    for (const x of qsoMsgs) if (!x.noise) ids.add(x.party.id);
    const ps = [...ids].map(id => data.parties[id]);
    const home = ps.filter(p => p.side === "home"), rest = ps.filter(p => p.side !== "home");
    const grp = list => list.length ? `<div class="grp">${list.map(p => `<div class="p" data-id="${esc(p.id)}">${avatar(p)}<small>${esc(p.name || p.call || p.id)}</small></div>`).join("")}</div>` : "";
    el("strip").innerHTML = grp(rest) + grp(home);
    strip = m.qso;
  }

  function show(k) {
    cur = k;
    const m = c.msgs[k];
    if (!m) return;
    const p = m.party;
    if (strip !== m.qso) buildStrip(m);
    $$("#strip .p").forEach(x => x.classList.toggle("on", x.dataset.id === p.id));
    const q = data.s.qsos[m.qso];
    el("ctitle").textContent = c.all ? q.title : c.title;
    el("csub").textContent = (c.all ? q.subtitle : c.subtitle) || data.s.title;
    el("bigav").innerHTML = avatar(p);
    el("big").style.setProperty("--ring", m.noise ? "#8696a0" : p.color);
    const bg = el("bg");
    if (p.imageUrl) { bg.style.backgroundImage = `url('${p.imageUrl}')`; bg.classList.add("on"); } else bg.classList.remove("on");
    el("wname").textContent = m.noise ? "Rauschen" : (p.call || p.name || p.id);
    const meta = [];
    if (p.fullName) meta.push(p.fullName);
    else if (p.name && p.call) meta.push(p.name);
    if (p.dok) meta.push("DOK " + p.dok);
    if (p.locator) meta.push(p.locator);
    meta.push(p.side === "home" ? (p.kind === "recording" ? "eigene Station · Aufnahme" : "eigene Station") : p.kind === "monitor" ? "mitgehört" : p.kind === "noise" ? "" : "Gegenstation");
    el("wmeta").textContent = meta.filter(Boolean).join(" · ");
    const cap = el("cap");
    if (m.text) {
      const parts = m.text.split(/(\s+)/);
      cap.className = "caption";
      cap.innerHTML = parts.map(w => /^\s+$/.test(w) ? w : `<span class="w">${esc(w)}</span>`).join("") + (m.uncertain ? ' <span class="w on">(?)</span>' : "");
      words = $$(".w", cap);
    } else {
      cap.className = "caption unclear";
      cap.textContent = m.noise ? "(nur Rauschen)" : "(kein verständlicher Text)";
      words = [];
    }
    cap.scrollTop = 0;
    el("capmeta").textContent = `${m.t} · Durchgang ${k + 1} von ${c.msgs.length}`;
    const r = m.freq || m.mode ? m : (c.rig || mainRig([], data.s.qsos[m.qso]));
    el("rig").textContent = r ? rig(r, true) : "Frequenz unbekannt";
    if (box) {
      // the dial needle stands at the frequency within its band
      const b = r && BANDS.find(([lo, hi]) => r.freq >= lo && r.freq <= hi);
      el("needle").style.left = (b ? 4 + 92 * (r.freq - b[0]) / (b[1] - b[0]) : 50) + "%";
    }
    el("dir").textContent = m.dir ? (m.dir === "tx" ? "TX" : "RX") : "";
    el("dir").className = "dir " + m.dir;
    el("clock").textContent = m.t;
    segs.forEach((s, i) => { s.classList.toggle("done", i < k); s.classList.toggle("cur", i === k); });
    history.replaceState(null, "", `${base}/call/${ci}/${k}`);
    paintTime();
  }

  function paintTime() {
    const m = c.msgs[cur];
    if (!m) return;
    const t = player.idx === cur ? (player.audio.currentTime || 0) : 0;
    const d = player.idx === cur && isFinite(player.audio.duration) ? player.audio.duration : m.dur || 1;
    const frac = Math.min(1, t / d);
    const n = Math.ceil(frac * words.length);
    words.forEach((w, i) => w.classList.toggle("on", i < n));
    if (n && words[n - 1]) {
      const cap = el("cap"), w = words[n - 1];
      if (w.offsetTop > cap.scrollTop + cap.clientHeight - 30) cap.scrollTop = w.offsetTop - 30;
    }
    const el2 = offsets[cur] + frac * m.dur;
    el("elapsed").textContent = fmt(el2);
    el("tlhead").style.left = (total ? el2 / total * 100 : 0) + "%";
  }

  function paint(type) {
    if (type === "time") { paintTime(); return; }
    if (type === "end") { el("state").textContent = "Mitschnitt zu Ende"; el("state").className = "state paused"; }
    if (type === "blocked") { el("state").textContent = "Bereit – Play drücken"; el("state").className = "state paused"; }
    if (player.idx >= 0 && player.idx !== cur) show(player.idx);
    const on = player.playing();
    if (box) { Boombox.setPlaying(on); el("play").classList.toggle("down", on); }
    else el("play").innerHTML = on ? ICON.pause : ICON.play;
    el("stage").classList.toggle("speaking", on);
    if (type === "change") {
      el("state").className = "state" + (on ? "" : " paused");
      el("state").textContent = on ? (c.msgs[cur]?.noise ? "Rauschen …" : "spricht …") : player.idx >= 0 ? "pausiert" : (cur >= 0 ? "Bereit – Play drücken" : "");
    }
  }
  player.subs.add(paint);

  // level rings
  let raf = 0, smooth = 0;
  const peakLevel = () => {
    const m = c.msgs[player.idx];
    if (!m || !m.peaks || !player.audio.duration) return 0;
    const i = Math.min(m.peaks.length - 1, Math.floor(player.audio.currentTime / player.audio.duration * m.peaks.length));
    return m.peaks[i] / 100;
  };
  function tick() {
    let lv = player.playing() ? (player.analyser ? player.level() : peakLevel() * .7) : 0;
    smooth = smooth * .7 + lv * .3;
    el("r1").style.transform = `scale(${1 + smooth * .35})`;
    el("r2").style.transform = `scale(${1 + smooth * .7})`;
    el("r2").style.opacity = player.playing() ? String(.15 + smooth * .5) : "0";
    if (box) Boombox.level(player.playing() ? smooth : 0);
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  const keys = e => {
    if (e.target.closest("input,textarea")) return;
    if (picker) {
      if (e.key === "Escape") closePicker();
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const rows = $$(".qp-row", picker), i = rows.indexOf(document.activeElement);
        const r = rows[Math.max(0, Math.min(rows.length - 1, (i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1))))];
        if (r) {
          r.focus({ preventScroll: true });
          const list = r.parentElement, y = r.offsetTop - list.offsetTop;
          if (y < list.scrollTop) list.scrollTop = y;
          else if (y + r.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = y + r.offsetHeight - list.clientHeight;
        }
      }
      return;
    }
    if (box && (e.key === "q" || e.key === "Q")) { el("qsos").click(); return; }
    if (e.key === " ") { e.preventDefault(); el("play").click(); }
    else if (e.key === "ArrowRight") el("next").click();
    else if (e.key === "ArrowLeft") el("prev").click();
    else if (e.key === "Escape") el("hang").click();
    else return;
  };
  document.addEventListener("keydown", keys);

  const k0 = startK !== null && startK >= 0 && startK < c.msgs.length ? startK : first();
  show(k0);
  const thisView = view = { name: "call", cleanup() { closePicker(); cancelAnimationFrame(raf); document.removeEventListener("keydown", keys); player.subs.delete(paint); player.stop(); } };
  if (!box) { player.play(k0); return; }
  // the boombox: the cassette goes in (unless it is in already), the boombox stands up, then it plays
  (async () => {
    const t = tape || { title: data.s.title, sub: "" };
    if (!(await Boombox.mount(el("boombox")))) {
      if (view === thisView) { view.cleanup(); renderCall(sid, data, ci, k0, {}); }
      return;
    }
    if (view !== thisView) return;
    if (opt.fresh) { await Boombox.insertAndPlay(t.title, t.sub); await Boombox.toBox(); }
    else { Boombox.setDeck(t.title, t.sub, true); await Boombox.toBox(0); }
    if (view !== thisView) return;
    ready = true;
    el("call").classList.add("ready");
    player.play(k0);
  })();
}

route();
