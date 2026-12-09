"use strict";
/* QSOPlayer without its server: .qsop files are read, played, enriched with QRZ data and written
   back entirely in the browser. Packages are kept in this browser's IndexedDB; nothing is uploaded.
   The only network traffic besides loading the page is the QRZ lookup, from the browser to QRZ.com. */
const QSOLocal = (() => {
  const MIME = "application/vnd.qsoplayer+zip";
  const SESSION = "session.json";
  const PEAKS = 40;
  const IMAGE_MAX = 640;
  const QRZ_XML = "https://xmldata.qrz.com/xml/current/";
  const TYPES = { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac",
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", svg: "image/svg+xml", json: "application/json", txt: "text/plain" };
  const typeOf = name => TYPES[(name.split(".").pop() || "").toLowerCase()] || "application/octet-stream";
  const enc = new TextEncoder(), dec = new TextDecoder();

  /* ---------- ZIP reading (stored + deflate via DecompressionStream) ---------- */
  async function readZip(blob) {
    const tailLen = Math.min(blob.size, 65557);
    const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("keine ZIP-Datei");
    const count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
    if (cdOff === 0xffffffff || count === 0xffff) throw new Error("ZIP64-Dateien werden nicht unterstützt");
    const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const entries = new Map();
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw new Error("ZIP-Verzeichnis beschädigt");
      const nlen = cd.getUint16(p + 28, true), xlen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
      entries.set(name, { name, method: cd.getUint16(p + 10, true), crc: cd.getUint32(p + 16, true),
        csize: cd.getUint32(p + 20, true), size: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true) });
      p += 46 + nlen + xlen + clen;
    }
    async function raw(e) {
      const h = new DataView(await blob.slice(e.off, e.off + 30).arrayBuffer());
      if (h.getUint32(0, true) !== 0x04034b50) throw new Error("ZIP-Eintrag beschädigt: " + e.name);
      const start = e.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      return blob.slice(start, start + e.csize);
    }
    async function file(name) {
      const e = entries.get(name);
      if (!e) return null;
      const r = await raw(e);
      if (e.method === 0) return r.slice(0, r.size, typeOf(name));
      if (e.method === 8) return new Blob([await new Response(r.stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()], { type: typeOf(name) });
      throw new Error(`Kompressionsverfahren ${e.method} wird nicht unterstützt (${name})`);
    }
    return { entries, raw, file };
  }

  /* a package may wrap everything in one top-level folder */
  function sessionRoot(zip) {
    if (zip.entries.has(SESSION)) return "";
    const roots = [...zip.entries.keys()].filter(n => n.endsWith("/" + SESSION) && n.split("/").length === 2);
    return roots.length === 1 ? roots[0].slice(0, -SESSION.length) : null;
  }

  /* ---------- ZIP writing (everything stored, like qsoplayer pack does for media) ---------- */
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function dosTime(d) {
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  /* files: [{name, blob, crc?}] in order; mimetype must come first */
  async function writeZip(files) {
    const parts = [], central = [];
    let offset = 0;
    const { time, date } = dosTime(new Date());
    for (const f of files) {
      const name = enc.encode(f.name);
      const size = f.blob.size;
      const crc = f.crc ?? crc32(new Uint8Array(await f.blob.arrayBuffer()));
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(lh.buffer, name, f.blob);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(ch.buffer, name);
      offset += 30 + name.length + size;
      if (offset > 0xfffffff0) throw new Error("Paket größer als 4 GB");
    }
    const cdSize = central.reduce((s, b) => s + (b.byteLength ?? b.length), 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: MIME });
  }

  /* ---------- WAV: duration, waveform, Icom rig data ---------- */
  const ICOM = /IC-\S+ Voice Recorder Data\s+(\d+)\.(\d{3})\.(\d{2})\s+(\S+)\s+\S+\s+\S+\s+\S+\s+(TX|RX)\b/;
  function wavInfo(buf) {
    const v = new DataView(buf), out = {};
    const tag = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    if (buf.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return out;
    let fmt = null, data = null;
    for (let i = 12; i + 8 <= buf.byteLength;) {
      const id = tag(i), size = v.getUint32(i + 4, true), body = i + 8;
      if (id === "fmt " && size >= 16) fmt = { format: v.getUint16(body, true), ch: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
      else if (id === "data") data = [body, Math.min(size, buf.byteLength - body)];
      else if (id === "LIST") {
        const m = ICOM.exec(dec.decode(new Uint8Array(buf, body, Math.min(size, buf.byteLength - body))).replace(/\0/g, " "));
        if (m) { out.frequency = +m[1] * 1e6 + +m[2] * 1e3 + +m[3] * 10; out.mode = m[4].toUpperCase(); out.direction = m[5].toLowerCase(); }
      }
      i = body + size + (size & 1);
    }
    if (!fmt || !data || !fmt.ch || !fmt.rate || (fmt.bits !== 8 && fmt.bits !== 16)) return out;
    const bps = fmt.bits / 8, frames = Math.floor(data[1] / (bps * fmt.ch));
    out.duration = frames / fmt.rate;
    const rms = [];
    for (let k = 0; k < PEAKS; k++) {
      const a = Math.floor(k * frames / PEAKS), b = Math.max(a + 1, Math.floor((k + 1) * frames / PEAKS));
      let sum = 0, n = 0;
      for (let f = a; f < b && f < frames; f++) {
        const o = data[0] + f * bps * fmt.ch;
        const x = bps === 2 ? v.getInt16(o, true) : (v.getUint8(o) - 128) * 256;
        sum += x * x; n++;
      }
      rms.push(n ? Math.sqrt(sum / n) : 0);
    }
    const max = Math.max(...rms) || 1;
    out.peaks = rms.map(x => Math.round(x / max * 100));
    return out;
  }

  /* ---------- session.json → the shape the player uses (mirrors the Go server) ---------- */
  const PALETTE = ["#e542a3", "#1f7aec", "#d4793a", "#7e55d3", "#02a698", "#c13d3d", "#6b9e1f", "#b5609a", "#3b8fb5", "#a37b1a", "#5f66cd", "#d1477a"];
  const colorFor = id => { let h = 0; for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
  const imageName = id => id.replace(/[/ ]/g, "_");
  const sessionId = name => name.replace(/\.qsop$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "qsop";

  function startOf(s, date) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) return s;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s.replace(" ", "T");
    if (/^\d{2}:\d{2}:\d{2}$/.test(s) && date) return `${date}T${s}`;
    return null;
  }

  /* reads and checks a package; with media=true also creates blob URLs, durations and waveforms */
  async function load(blob, id, media, onProgress) {
    const zip = await readZip(blob);
    const mt = zip.entries.get("mimetype");
    if (mt) { const t = (await (await zip.file("mimetype")).text()).trim(); if (t !== MIME) throw new Error(`keine QSOPlayer-Datei (mimetype ${t})`); }
    const root = sessionRoot(zip);
    if (root === null) throw new Error("session.json fehlt");
    let s;
    try { s = JSON.parse(await (await zip.file(root + SESSION)).text()); } catch (e) { throw new Error("session.json: " + e.message); }
    const errors = [];
    if (s.format !== "qsoplayer/1") throw new Error(`format ist „${s.format}“, erwartet qsoplayer/1`);
    s.id = id;
    s.title = s.title || id;
    const parties = {}, qsos = {};
    for (const p of s.parties || []) {
      if (!p.id) { errors.push("Station ohne id"); continue; }
      parties[p.id] = p;
      p.side = p.side || "remote"; p.kind = p.kind || "station"; p.color = p.color || colorFor(p.id);
      if (!p.image) for (const ext of ["jpg", "jpeg", "png", "webp", "svg"]) {
        for (const b of [imageName(p.id), imageName(p.id).toLowerCase()]) if (!p.image && zip.entries.has(root + `images/${b}.${ext}`)) p.image = `images/${b}.${ext}`;
      }
    }
    for (const q of s.qsos || []) { if (!q.id) errors.push("QSO ohne id"); else qsos[q.id] = q; }
    const txs = [];
    for (const t of s.transmissions || []) {
      if (!qsos[t.qso]) { errors.push(`Durchgang ${t.id}: unbekanntes QSO ${t.qso}`); continue; }
      if (!parties[t.party]) { errors.push(`Durchgang ${t.id}: unbekannte Station ${t.party}`); continue; }
      const st = startOf(t.start || "", s.date);
      if (!st) { errors.push(`Durchgang ${t.id}: Startzeit ${t.start}`); continue; }
      t.start = st;
      if (t.mode) t.mode = t.mode.toUpperCase();
      const q = qsos[t.qso];
      if (!t.frequency && q.frequency) t.frequency = q.frequency;
      if (!t.mode && q.mode) t.mode = q.mode.toUpperCase();
      if (t.audio && !zip.entries.has(root + t.audio)) t.audio = "";
      txs.push(t);
    }
    if (errors.length) throw new Error(errors.slice(0, 5).join("; ") + (errors.length > 5 ? ` (+${errors.length - 5})` : ""));
    txs.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    s.transmissions = txs;
    s.parties = Object.values(parties);
    s.qsos = s.qsos || [];
    const urls = [];
    let done = 0;
    for (const t of txs) {
      if (!t.audio) continue;
      if (media) {
        const b = await zip.file(root + t.audio);
        t.audioUrl = URL.createObjectURL(b); urls.push(t.audioUrl);
        if (Array.isArray(t.peaks)) t.peaks = t.peaks.slice(0, 1000).map(x => Math.min(100, Math.max(0, +x || 0)));
        const complete = t.peaks && t.peaks.length && t.duration && t.frequency && t.mode && t.direction;
        if (!complete && t.audio.toLowerCase().endsWith(".wav")) {
          const w = wavInfo(await b.arrayBuffer());
          if (!t.duration && w.duration) t.duration = w.duration;
          if (w.peaks) t.peaks = w.peaks;
          if (!t.frequency && w.frequency) t.frequency = w.frequency;
          if (!t.mode && w.mode) t.mode = w.mode;
          if (!t.direction && w.direction) t.direction = w.direction;
        }
      } else if (!t.duration && t.audio.toLowerCase().endsWith(".wav")) {
        const e = zip.entries.get(root + t.audio);
        t.duration = Math.max(0, (e.size - 44) / 32000); // estimate for the library card (16 kHz mono 16 bit)
      }
      if (onProgress && ++done % 25 === 0) onProgress(done, txs.length);
    }
    if (media) for (const p of s.parties) if (p.image) { p.imageUrl = URL.createObjectURL(await zip.file(root + p.image)); urls.push(p.imageUrl); }
    return { session: s, urls, zip, root };
  }

  function summary(s, id, size) {
    const rigs = [], seen = new Set();
    let duration = 0;
    for (const t of s.transmissions) {
      duration += t.duration || 0;
      const k = `${t.frequency || 0}|${t.mode || ""}`;
      if ((t.frequency || t.mode) && !seen.has(k)) { seen.add(k); rigs.push({ frequency: t.frequency || 0, mode: t.mode || "" }); }
    }
    return { id, title: s.title, event: s.event, date: s.date, qsos: s.qsos.length, transmissions: s.transmissions.length,
      duration, rigs, packaged: true, size };
  }

  /* ---------- storage: IndexedDB in this browser, memory if that is not available ---------- */
  const mem = new Map();
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(res => {
      try {
        const r = indexedDB.open("qsoplayer", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("packages", { keyPath: "id" });
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    if (!d) { const o = fn(null); return o && o.result !== undefined ? o.result : undefined; }
    return new Promise((res, rej) => {
      const t = d.transaction("packages", mode);
      const out = fn(t.objectStore("packages"));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined);
      t.onerror = () => rej(t.error);
    });
  }
  const store = {
    all: () => tx("readonly", s => s ? s.getAll() : { result: [...mem.values()] }),
    get: id => tx("readonly", s => s ? s.get(id) : { result: mem.get(id) }),
    put: rec => tx("readwrite", s => s ? s.put(rec) : (mem.set(rec.id, rec), null)),
    del: id => tx("readwrite", s => s ? s.delete(id) : (mem.delete(id), null)),
  };
  const opened = new Map(); // id -> {session, urls}
  function forget(id) { const o = opened.get(id); if (o) { o.urls.forEach(u => URL.revokeObjectURL(u)); opened.delete(id); } }

  /* ---------- QRZ.com, straight from the browser ---------- */
  const CALL = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,4}[A-Z]$/;
  const partyCalls = p => (p.call || p.id).toUpperCase().split(/[/+ ,]+/).filter(c => CALL.test(c));
  function niceCase(s) {
    s = (s || "").split(/\s+/).filter(Boolean).join(" ");
    if (!s || s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[ \-'.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  }
  const isClub = r => /^D[A-R]0[A-Z]/.test(r.call) || /club/i.test(r.first);
  async function qrzGet(params) {
    const r = await fetch(QRZ_XML + "?" + new URLSearchParams({ ...params, agent: "qsoplayer-web" }), { cache: "no-store" });
    const x = new DOMParser().parseFromString(await r.text(), "application/xml");
    const g = (sel) => x.getElementsByTagName(sel)[0]?.textContent?.trim() || "";
    return { key: g("Key"), error: g("Error"), subExp: g("SubExp"),
      call: g("call"), fname: g("fname"), name: g("name"), nickname: g("nickname"), image: g("image") };
  }
  async function qrzImage(url) {
    const r = await fetch(url, { mode: "cors", cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const bmp = await createImageBitmap(await r.blob());
    const f = Math.min(1, IMAGE_MAX / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * f)); c.height = Math.max(1, Math.round(bmp.height * f));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("JPEG"))), "image/jpeg", 0.85));
  }

  /* ---------- writing a changed package ---------- */
  const CREDITS = "images/SOURCES.txt";
  async function readCredits(zip, root) {
    const m = new Map(), f = await zip.file(root + CREDITS);
    if (f) for (const line of (await f.text()).split("\n")) { const i = line.indexOf(" – "); if (i > 0 && !line.startsWith("#")) m.set(line.slice(0, i), line); }
    return m;
  }
  /* writes the package anew: mimetype, the given session.json, every old file except `remove`,
     then `add` (Map path -> Blob) and the credits; stores it and returns the new record */
  async function repack(rec, zip, root, session, add, remove, credits) {
    const files = [{ name: "mimetype", blob: new Blob([MIME]) },
      { name: SESSION, blob: new Blob([JSON.stringify(session, null, 1) + "\n"], { type: "application/json" }) }];
    const skip = new Set(["mimetype", SESSION, CREDITS, ...remove, ...add.keys()]);
    for (const [name, e] of zip.entries) {
      if (!name.startsWith(root) || name.endsWith("/")) continue;
      const rel = name.slice(root.length);
      if (skip.has(rel)) continue;
      files.push(e.method === 0 ? { name: rel, blob: await zip.raw(e), crc: e.crc } : { name: rel, blob: await zip.file(name) });
    }
    for (const [f, b] of add) files.push({ name: f, blob: b });
    if (credits.size) files.push({ name: CREDITS, blob: new Blob([
      "# Sources of the party pictures and names. Pictures belong to their owners; fetched via the QRZ.com XML API or chosen in QSOPlayer.\n" +
      [...credits.keys()].sort().map(k => credits.get(k) + "\n").join("")]) });
    const blob = await writeZip(files);
    const { session: checked } = await load(blob, rec.id, false);
    forget(rec.id);
    const next = { ...rec, blob, summary: summary(checked, rec.id, blob.size) };
    await store.put(next);
    return next;
  }

  /* ---------- the API the player uses ---------- */
  return {
    standalone: true,
    async info() { return { version: "web", readOnly: false, standalone: true, extension: ".qsop" }; },
    async list() {
      return (await store.all()).map(r => ({ ...r.summary, added: r.added })).sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.id.localeCompare(b.id));
    },
    async get(id, onProgress) {
      if (opened.has(id)) return opened.get(id).session;
      const rec = await store.get(id);
      if (!rec) throw new Error("nicht in diesem Browser gespeichert");
      const { session, urls } = await load(rec.blob, id, true, onProgress);
      opened.set(id, { session, urls });
      return session;
    },
    /* checks a .qsop file and keeps it in this browser; returns {id} or throws (err.exists = true on name clash) */
    async open(file, replace) {
      const id = sessionId(file.name);
      if (!replace && await store.get(id)) { const e = new Error("gibt es schon"); e.exists = true; e.id = id; throw e; }
      const { session } = await load(file, id, false);
      forget(id);
      await store.put({ id, name: file.name, blob: file, added: Date.now(), summary: summary(session, id, file.size) });
      return { id };
    },
    async remove(id) { forget(id); await store.del(id); },
    async download(id) { const rec = await store.get(id); return { blob: rec.blob, name: rec.name || id + ".qsop" }; },

    /* QRZ lookup with a login that is only used for this run; returns {log, stats} */
    async qrz(id, { user, password, force }, onLog) {
      const rec = await store.get(id);
      const log = [];
      const say = m => { log.push(m); onLog && onLog(m); };
      const { zip, root } = await load(rec.blob, id, false);
      const s = JSON.parse(await (await zip.file(root + SESSION)).text());
      const login = await qrzGet({ username: user, password });
      if (!login.key) throw new Error("QRZ-Anmeldung fehlgeschlagen: " + (login.error || "unbekannt"));
      let key = login.key;
      say(!login.subExp || /non-subscriber/i.test(login.subExp)
        ? "Warnung: QRZ meldet kein XML-Abo – Namen und Bilder fehlen dann meistens"
        : `QRZ-Anmeldung ok (Abo bis ${login.subExp})`);
      const cache = new Map();
      async function look(call) {
        if (cache.has(call)) return cache.get(call);
        let r = await qrzGet({ s: key, callsign: call });
        if (!r.key || /Session Timeout|Invalid session key/.test(r.error)) {
          const l = await qrzGet({ username: user, password });
          key = l.key; r = await qrzGet({ s: key, callsign: call });
        }
        let rec = null;
        if (r.call && !/^Not found/.test(r.error)) {
          let fname = r.fname.split(/\s+/).filter(Boolean).join(" "), last = r.name.split(/\s+/).filter(Boolean).join(" ");
          if ((fname + last) && fname + last === (fname + last).toUpperCase()) { fname = niceCase(fname); last = niceCase(last); }
          rec = { call, first: niceCase(r.nickname) || fname, full: `${fname} ${last}`.trim(), image: r.image };
        }
        cache.set(call, rec);
        await new Promise(res => setTimeout(res, 250)); // be gentle with the API
        return rec;
      }
      const stats = { names: 0, pictures: 0, "no name": 0, "no picture": 0, "pictures blocked": 0, unchanged: 0 };
      const images = new Map(); // file name -> blob
      const credits = await readCredits(zip, root);
      const today = new Date().toISOString().slice(0, 10);
      const hasImage = p => p.image || ["jpg", "jpeg", "png", "webp", "svg"].some(e => zip.entries.has(root + `images/${imageName(p.id)}.${e}`));
      for (const p of s.parties || []) {
        const calls = partyCalls(p);
        if (!calls.length || p.kind === "noise" || p.kind === "monitor") continue;
        const wantNames = force || !p.name || !p.fullName, wantImage = force || !hasImage(p);
        if (!wantNames && !wantImage) { stats.unchanged++; continue; }
        const recs = [];
        for (const c of calls) { const r = await look(c); if (r) recs.push(r); }
        const line = [];
        if (wantNames) {
          const group = calls.length > 1;
          const firsts = recs.filter(r => r.first && !(group && isClub(r))).map(r => r.first);
          const fulls = recs.filter(r => r.full).map(r => (group ? `${r.full} (${r.call})` : r.full));
          let name = p.name || "", full = p.fullName || "";
          if ((!name || force) && p.kind !== "recording" && firsts.length) name = firsts.join(", ");
          if ((!full || force) && fulls.length) full = fulls.join(", ");
          if (name !== (p.name || "") || full !== (p.fullName || "")) {
            if (name) p.name = name; if (full) p.fullName = full;
            line.push(`Name „${name}“, voller Name „${full}“`); stats.names++;
          } else if (!fulls.length) { line.push("kein Name"); stats["no name"]++; }
        }
        if (wantImage) {
          let got = false, blocked = false;
          for (const r of recs) {
            if (!r.image) continue;
            try {
              const jpg = await qrzImage(r.image);
              const file = imageName(p.id) + ".jpg";
              images.set(file, jpg);
              credits.set(file, `${file} – picture of ${r.call} from https://www.qrz.com/db/${r.call} (${today})`);
              line.push(`Bild von ${r.call} (${Math.round(jpg.size / 1024)} KB)`); stats.pictures++; got = true; break;
            } catch (e) { blocked = true; }
          }
          if (!got) { if (blocked) { line.push("Bild von QRZ gesperrt"); stats["pictures blocked"]++; } else { line.push("kein Bild"); stats["no picture"]++; } }
        }
        say(`${p.id}: ${line.join("; ") || "nichts Neues"}`);
      }
      if (stats.names) credits.set("names", `names – first and last names of the parties from https://www.qrz.com (${today})`);
      const add = new Map([...images].map(([f, b]) => ["images/" + f, b]));
      await repack(rec, zip, root, s, add, new Set(), credits);
      return { log, stats };
    },
    /* gives station pid a new picture (a JPEG blob, already scaled by the player) or removes it (blob = null) */
    async setImage(id, pid, blob) {
      const rec = await store.get(id);
      if (!rec) throw new Error("nicht in diesem Browser gespeichert");
      const { zip, root } = await load(rec.blob, id, false);
      const s = JSON.parse(await (await zip.file(root + SESSION)).text());
      const p = (s.parties || []).find(x => x.id === pid);
      if (!p) throw new Error("unbekannte Station " + pid);
      const base = imageName(pid), remove = new Set();
      for (const b of [base, base.toLowerCase()]) for (const e of ["jpg", "jpeg", "png", "webp", "svg"]) remove.add(`images/${b}.${e}`);
      if (p.image && p.image.startsWith("images/")) remove.add(p.image);
      delete p.image;
      const credits = await readCredits(zip, root);
      for (const r of remove) credits.delete(r.slice(7));
      const add = new Map();
      if (blob) {
        add.set(`images/${base}.jpg`, blob);
        credits.set(base + ".jpg", `${base}.jpg – picture of ${pid} chosen in QSOPlayer (${new Date().toISOString().slice(0, 10)})`);
      }
      await repack(rec, zip, root, s, add, remove, credits);
    },
    _test: { readZip, writeZip, wavInfo, crc32, sessionId, niceCase, partyCalls },
  };
})();
