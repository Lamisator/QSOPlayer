/* QSOPlayer: a 3D boombox that pops up (model made with Meshy, boombox.glb). When a QSO is opened, a
   cassette with its title is put into the deck, PLAY goes down and the reels turn; then the QSO opens.
   Cassette, door, key symbols and sounds are made here; the six transport keys are separate meshes
   in the model (key0 … key5, split off in tools/boombox-split.py) so that they can move. */
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";

// positions in model units (the model is about 1.9 wide, front at z ≈ 0.28), see tools/boombox-split.py
const DECK = { x: 0, y: -0.144, z: 0.262, w: 0.44, h: 0.276 };      // where the cassette sits
const DOOR = { y0: -0.40, y1: 0.075, w: 0.54, z: 0.292 };             // smoked glass, hinged at the bottom
const KEYS = { xs: [-0.314, -0.187, -0.062, 0.063, 0.189, 0.314], top: 0.426, z: 0.115, press: 0.028 };
const SYMBOLS = ["●", "▶", "◀◀", "▶▶", "■", "⏏"];
// the boombox view of the call: straight from the front, this part of the model fills the canvas
const FRAME = { x0: -0.97, x1: 0.97, y0: -0.69, y1: 0.69, front: 0.283 };
const PLAY = 1, STOP = 4, EJECT = 5;
const CONE = { scale: 0.05, push: 0.006 }; // speaker cones at full level

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let st = null; // the mounted stage

function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function fitText(g, text, max, size, weight = "600") {
  let s = size;
  do { g.font = `${weight} ${s}px "Segoe UI",Helvetica,Arial,sans-serif`; s -= 2; } while (g.measureText(text).width > max && s > 12);
}

/* the front of a compact cassette with a label for this QSO; the reels are separate meshes */
function cassetteFace(title, sub) {
  return canvasTexture(1024, 642, (g, w, h) => {
    g.fillStyle = "#1b1d22"; roundRect(g, 0, 0, w, h, 34); g.fill();
    for (const [x, y] of [[40, 40], [w - 40, 40], [40, h - 40], [w - 40, h - 40], [w / 2, h - 52]]) {
      g.fillStyle = "#0b0c0e"; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill();
    }
    // label
    const lx = 62, ly = 46, lw = w - 124, lh = 400;
    g.fillStyle = "#f3ead2"; roundRect(g, lx, ly, lw, lh, 18); g.fill();
    g.fillStyle = "#e0542e"; g.fillRect(lx, ly + 112, lw, 16);
    g.fillStyle = "#f2a531"; g.fillRect(lx, ly + 136, lw, 16);
    g.fillStyle = "#1b1d22"; g.textBaseline = "alphabetic";
    fitText(g, title || "QSO", lw - 120, 76, "700");
    g.fillText(title || "QSO", lx + 34, ly + 84);
    g.font = '700 40px "Segoe UI",Helvetica,Arial,sans-serif';
    g.fillStyle = "#e0542e"; g.fillText("A", lx + lw - 66, ly + 84);
    g.fillStyle = "#444";
    fitText(g, sub || "", lw - 70, 40, "600");
    g.fillText(sub || "", lx + 34, ly + lh - 30);
    // window with tape
    const wx = 262, wy = ly + 180, ww = w - 524, wh = 150;
    g.fillStyle = "#0e0f12"; roundRect(g, wx - 70, wy - 14, ww + 140, wh + 28, 70); g.fill();
    g.fillStyle = "#2b2116"; roundRect(g, wx, wy, ww, wh, 16); g.fill();
    g.fillStyle = "#5b3a22"; g.beginPath(); g.arc(wx + 40, wy + wh / 2, 62, 0, 7); g.fill();
    g.beginPath(); g.arc(wx + ww - 40, wy + wh / 2, 40, 0, 7); g.fill();
    // bottom with the tape head openings
    g.fillStyle = "#26282e";
    g.beginPath(); g.moveTo(150, h); g.lineTo(200, h - 92); g.lineTo(w - 200, h - 92); g.lineTo(w - 150, h); g.fill();
    g.fillStyle = "#0b0c0e";
    for (const x of [300, w / 2 - 40, w / 2 + 40 - 50, w - 350]) g.fillRect(x, h - 50, 50, 30);
    g.fillStyle = "#9a9a9a"; g.font = '500 24px "Segoe UI",Helvetica,Arial,sans-serif';
    g.fillText("QSOPlayer · C90", 70, h - 24);
  });
}

function reelTexture() {
  return canvasTexture(256, 256, (g, w) => {
    const c = w / 2;
    g.clearRect(0, 0, w, w);
    g.fillStyle = "#f4f1ea"; g.beginPath(); g.arc(c, c, 120, 0, 7); g.fill();
    g.fillStyle = "#1b1d22"; g.beginPath(); g.arc(c, c, 54, 0, 7); g.fill();
    g.fillStyle = "#f4f1ea";
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      g.save(); g.translate(c, c); g.rotate(a); g.fillRect(-9, 30, 18, 26); g.restore();
    }
    g.strokeStyle = "#c9c2b4"; g.lineWidth = 6;
    for (let i = 0; i < 3; i++) {
      const a = i * 2 * Math.PI / 3;
      g.beginPath(); g.arc(c + Math.cos(a) * 88, c + Math.sin(a) * 88, 18, 0, 7); g.stroke();
    }
  });
}

function makeCassette(title, sub) {
  const grp = new THREE.Group();
  const { w, h } = DECK, d = 0.04;
  const shell = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.45, metalness: 0.05 });
  const face = new THREE.MeshStandardMaterial({ map: cassetteFace(title, sub), roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [shell, shell, shell, shell, face, shell]);
  grp.add(body);
  const reelMat = new THREE.MeshStandardMaterial({ map: reelTexture(), transparent: true, roughness: 0.5 });
  const r = 0.031;
  grp.reels = [-1, 1].map(s => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40), reelMat);
    // window centre on the face texture: x 262+40 … 762-40 of 1024, y 226+75 of 642
    m.position.set(s * w * (250 / 1024), h * (0.5 - 301 / 642), d / 2 + 0.0015);
    grp.add(m);
    return m;
  });
  return grp;
}

function symbolMaterial(sym, active) {
  return new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false,
    map: canvasTexture(128, 128, (g, w) => {
      g.clearRect(0, 0, w, w);
      g.fillStyle = sym === "●" ? "#d8321f" : active ? "#0a8f3c" : "#26282d";
      g.font = `700 ${sym.length > 1 ? 54 : 76}px "Segoe UI Symbol","DejaVu Sans",Arial,sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(sym, w / 2, w / 2 + 4);
    }),
  });
}

/* short mechanical sounds, synthesized (no audio files) */
const sfx = {
  ctx: null,
  get() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  },
  click(vol = 0.5, freq = 1800, len = 0.05, thump = 120) {
    const c = this.get(); if (!c) return;
    const t = c.currentTime, n = Math.floor(c.sampleRate * len), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
    const s = c.createBufferSource(); s.buffer = b;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.9;
    const gn = c.createGain(); gn.gain.value = vol;
    s.connect(f).connect(gn).connect(c.destination); s.start(t);
    const o = c.createOscillator(), og = c.createGain();
    o.frequency.setValueAtTime(thump, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.08);
    og.gain.setValueAtTime(vol * 0.8, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og).connect(c.destination); o.start(t); o.stop(t + 0.12);
  },
  motor(dur) {
    const c = this.get(); if (!c) return;
    const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = "sawtooth"; o.frequency.setValueAtTime(52, t); o.frequency.linearRampToValueAtTime(60, t + 0.3);
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 300;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.15); g.gain.setValueAtTime(0.05, t + dur - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
    const n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b;
    const hf = c.createBiquadFilter(); hf.type = "highpass"; hf.frequency.value = 4000;
    const hg = c.createGain(); hg.gain.setValueAtTime(0.0001, t); hg.gain.exponentialRampToValueAtTime(0.025, t + 0.3); hg.gain.setValueAtTime(0.025, t + dur - 0.2); hg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(hf).connect(hg).connect(c.destination); s.start(t);
  },
};

let modelPromise = null;
function loadModel() {
  if (!modelPromise) modelPromise = new GLTFLoader().loadAsync("boombox.glb").then(g => g.scene);
  return modelPromise;
}

/* e = s.box: 0 = seen from slightly above (popup), 1 = straight from the front with almost no
   perspective, FRAME filling the canvas (the boombox view of the call) */
function placeCamera(s) {
  const { camera, el } = s, e = s.box;
  camera.aspect = (el.clientWidth || 1) / (el.clientHeight || 1);
  s.renderer.setSize(el.clientWidth || 1, el.clientHeight || 1, false);
  camera.fov = 30 * Math.pow(1.2 / 30, e);
  const need0 = Math.max(1.55 / 2, 2.15 / 2 / camera.aspect);
  const need1 = Math.max((FRAME.y1 - FRAME.y0) / 2, (FRAME.x1 - FRAME.x0) / 2 / camera.aspect);
  const need = need0 + (need1 - need0) * e;
  const dist = need / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) + 0.3 + (FRAME.front - 0.3) * e;
  const ty = -0.02 * (1 - e) + (FRAME.y0 + FRAME.y1) / 2 * e;
  camera.position.set(0, ty + dist * 0.36 * (1 - e), dist);
  camera.lookAt(0, ty, 0);
  camera.near = Math.max(0.05, dist - 4);
  camera.far = dist + 6;
  camera.updateProjectionMatrix();
}

function pressKey(k, d) {
  k.userData.d = d;
  k.position.y = (k.userData.y0 || 0) - KEYS.press * d;
}

function webglOK() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; }
}

/* resolves true once the boombox stands in el, false without WebGL or model */
async function mount(el, opts = {}) {
  unmount();
  if (!webglOK()) return false;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(1.5, 2.5, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffc89a, 0.8); rim.position.set(-3, 1, -2); scene.add(rim);
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);

  const rig = new THREE.Group(); scene.add(rig);
  // soft shadow on the floor
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.1), new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false,
    map: canvasTexture(256, 128, (g, w, h) => {
      const r = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      r.addColorStop(0, "rgba(0,0,0,.55)"); r.addColorStop(1, "rgba(0,0,0,0)");
      g.setTransform(1, 0, 0, h / w, 0, 0); g.fillStyle = r; g.fillRect(0, 0, w, w);
    }),
  }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -0.665; rig.add(shadow);

  const s = st = { el, renderer, scene, camera, rig, raf: 0, keys: [], keyTo: [0, 0, 0, 0, 0, 0], cones: [], anim: null, alive: true, spin: 0, box: 0, level: 0, lv: 0 };

  const resize = () => placeCamera(s);
  s.ro = new ResizeObserver(resize); s.ro.observe(el); resize();

  let last = performance.now();
  function frame(now) {
    if (!s.alive) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (s.anim) s.anim(now);
    else s.keys.forEach((k, i) => k && pressKey(k, (k.userData.d || 0) + (s.keyTo[i] - (k.userData.d || 0)) * Math.min(1, dt * 22)));
    if (s.cassette) for (const r of s.cassette.reels) r.rotation.z -= s.spin * dt * 9;
    s.lv += (s.level - s.lv) * Math.min(1, dt * 25);
    for (const c of s.cones) { c.scale.setScalar(1 + s.lv * CONE.scale); c.position.z = s.lv * CONE.push; }
    renderer.render(scene, camera);
    s.raf = requestAnimationFrame(frame);
  }
  s.raf = requestAnimationFrame(frame);

  let model;
  try { model = await loadModel(); } catch (e) { unmount(); return false; }
  if (!s.alive) return false;
  model = model.clone(true);
  model.traverse(o => {
    const k = /^key(\d)$/.exec(o.name);
    if (k) s.keys[+k[1]] = o;
    const c = /^cone(\d)$/.exec(o.name);
    if (c) s.cones[+c[1]] = o;
  });
  rig.add(model);
  // symbols on the front end of each key
  s.keys.forEach((k, i) => {
    if (!k) return;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.085), symbolMaterial(SYMBOLS[i], i === PLAY));
    m.rotation.x = -Math.PI / 2;
    m.position.set(KEYS.xs[i], KEYS.top + 0.002, KEYS.z);
    k.add(m); // keys keep their world placement, so this follows the key down
    k.userData.y0 = k.position.y;
  });
  // the hinged door of the deck
  const door = new THREE.Group();
  door.position.set(DECK.x, DOOR.y0, DOOR.z);
  const dh = DOOR.y1 - DOOR.y0;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(DOOR.w - 0.03, dh - 0.03),
    new THREE.MeshPhysicalMaterial({ color: 0x1a2430, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.2, depthWrite: false }));
  glass.position.y = dh / 2;
  door.add(glass);
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.25 });
  for (const [w, h, x, y] of [[DOOR.w, 0.016, 0, 0.008], [DOOR.w, 0.016, 0, dh - 0.008], [0.016, dh, -DOOR.w / 2 + 0.008, dh / 2], [0.016, dh, DOOR.w / 2 - 0.008, dh / 2]]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.008), chrome);
    bar.position.set(x, y, 0);
    door.add(bar);
  }
  rig.add(door);
  s.door = door;
  if (opts.box) { s.box = 1; placeCamera(s); }
  el.classList.add("ready");
  return true;
}

function unmount() {
  if (!st) return;
  st.alive = false;
  cancelAnimationFrame(st.raf);
  st.ro.disconnect();
  st.renderer.dispose();
  st.renderer.domElement.remove();
  st = null;
}

// the way of a cassette between the hand (f = 0: high above the deck) and the deck (f = 1), in the
// door's own coordinates: the cassette is held by the door, so it is dropped into the opened door
// from the top and goes in with the door when it closes
const SEAT = new THREE.Vector3(0, DECK.y - DOOR.y0, DECK.z - DOOR.z);
const PATH = { start: new THREE.Vector3(0.05, SEAT.y + 1.45, 0.15), mid: new THREE.Vector3(0, SEAT.y + 0.36, SEAT.z), end: SEAT };
function flyPath(cas, f) {
  if (f < 0.6) cas.position.lerpVectors(PATH.start, PATH.mid, f / 0.6); else cas.position.lerpVectors(PATH.mid, PATH.end, (f - 0.6) / 0.4);
  const r = Math.max(0, 1 - f / 0.6);
  // upside down: the heads sit at the top of the deck (under the keys), so the open tape edge faces up
  cas.rotation.set(r * 0.4, r * 0.5, Math.PI + r * 0.3);
}

function putCassette(s, title, sub) {
  if (s.cassette) s.door.remove(s.cassette);
  const cas = s.cassette = makeCassette(title, sub);
  flyPath(cas, 0);
  s.door.add(cas);
  return cas;
}

/* the cassette comes out: if the tape runs (running, the default), it runs for a second more, STOP
   clicks (PLAY pops up) and the reels stand still for a second; then ⏏ goes down, the door opens
   and the cassette comes out. Uses the cassette in the deck, or puts one there first. */
function eject(title, sub, opts = {}) {
  const s = st;
  if (!s || !s.door) return Promise.resolve();
  const cas = s.cassette || putCassette(s, title, sub);
  flyPath(cas, 1);
  if (reduced()) { s.door.remove(cas); s.cassette = null; return Promise.resolve(); }
  const run = opts.running !== false;
  const play = s.keys[PLAY], stop = s.keys[STOP], key = s.keys[EJECT];
  const p0 = play ? play.userData.d || 0 : 0;
  const k = api.slow || 1, T = { run: (run ? 1000 : 0) * k, stop: (run ? 150 : 0) * k, halt: (run ? 1000 : 250) * k, press: 150 * k, open: 350 * k, out: 750 * k, close: 300 * k };
  const tStop = T.run, tPress = tStop + 2 * T.stop + T.halt, tOpen = tPress + T.press, tOut = tOpen + T.open * 0.6, tClose = tOut + T.out, tEnd = tClose + T.close;
  const t0 = performance.now();
  let stage = 0;
  s.spin = run ? 1 : 0;
  if (run) { if (play) pressKey(play, 1); sfx.motor(T.run / 1000 + 0.1); }
  return new Promise(done => {
    const at = (a, b, now) => b ? Math.min(1, Math.max(0, (now - t0 - a) / b)) : (now - t0 >= a ? 1 : 0);
    const down = (kk, d) => kk && pressKey(kk, d);
    s.anim = now => {
      // STOP goes down and springs back, and releases PLAY
      const sp = at(tStop, T.stop, now), sr = at(tStop + T.stop, T.stop, now);
      if (run) { down(stop, ease(sp) - ease(sr)); down(play, 1 - ease(sr)); s.spin = 1 - ease(at(tStop, 250 * k, now)); }
      else down(play, p0 * (1 - ease(at(0, T.press, now))));
      const p = at(tPress, T.press, now), up = at(tClose, T.close, now);
      down(key, ease(p) - ease(up));
      s.door.rotation.x = 0.55 * ease(at(tOpen, T.open, now)) * (1 - ease(up));
      flyPath(cas, 1 - ease(at(tOut, T.out, now)));
      if (stage === 0 && now - t0 >= tStop) { stage = 1; if (run) sfx.click(0.55, 1200, 0.06, 100); }
      if (stage === 1 && now - t0 >= tPress) { stage = 2; sfx.click(0.6, 1100, 0.07, 90); }
      if (stage === 2 && now - t0 >= tOpen) { stage = 3; sfx.click(0.3, 2500, 0.04, 200); }
      if (stage === 3 && now - t0 >= tEnd) { stage = 4; sfx.click(0.45, 1500, 0.06, 110); }
      if (stage === 4) {
        stage = 5; s.anim = null; s.spin = 0; s.keyTo = [0, 0, 0, 0, 0, 0];
        s.door.remove(cas); s.cassette = null;
        done();
      }
    };
  });
}

/* the cassette for this QSO goes in, PLAY goes down, the tape runs; resolves when it is time to open the QSO */
function insertAndPlay(title, sub) {
  const s = st;
  if (!s || !s.door || reduced()) return Promise.resolve();
  const cas = putCassette(s, title, sub);
  const play = s.keys[PLAY];
  const k = api.slow || 1, T = { open: 350 * k, fly: 750 * k, close: 300 * k, press: 150 * k, run: 1300 * k };
  const t0 = performance.now();
  let stage = 0;
  return new Promise(done => {
    const at = (a, b, now) => Math.min(1, Math.max(0, (now - t0 - a) / b));
    const tOpen = 0, tFly = tOpen + T.open, tClose = tFly + T.fly, tPress = tClose + T.close + 120 * k, tRun = tPress + T.press, tEnd = tRun + T.run;
    s.anim = now => {
      const open = ease(at(tOpen, T.open, now)) * (1 - ease(at(tClose, T.close, now)));
      s.door.rotation.x = open * 0.55;
      flyPath(cas, ease(at(tFly, T.fly, now)));
      if (play) pressKey(play, ease(at(tPress, T.press, now)));
      s.spin = ease(at(tRun, 300, now));
      if (stage === 0 && now - t0 >= tOpen) { stage = 1; sfx.click(0.25, 2500, 0.04, 200); }
      if (stage === 1 && now - t0 >= tClose + T.close) { stage = 2; sfx.click(0.45, 1500, 0.06, 110); }
      if (stage === 2 && now - t0 >= tPress + T.press) { stage = 3; sfx.click(0.6, 1100, 0.07, 90); sfx.motor(T.run / 1000 + 0.3); }
      if (stage === 3 && now - t0 >= tEnd) { stage = 4; s.anim = null; s.keyTo[PLAY] = 1; done(); }
    };
  });
}

/* the boombox stands up: from the popup view to straight from the front, FRAME filling the canvas */
function toBox(ms = 900) {
  const s = st;
  if (!s) return Promise.resolve();
  if (!ms || reduced()) { s.box = 1; placeCamera(s); return Promise.resolve(); }
  const t0 = performance.now(), d = ms * (api.slow || 1);
  return new Promise(done => {
    s.anim = now => {
      s.box = ease(Math.min(1, (now - t0) / d));
      placeCamera(s);
      if (s.box >= 1) { s.anim = null; done(); }
    };
  });
}

/* a cassette sits in the deck already (the boombox view opened without the insert sequence) */
function setDeck(title, sub, playing) {
  const s = st;
  if (!s || !s.door) return;
  flyPath(putCassette(s, title, sub), 1);
  setPlaying(playing);
  if (s.keys[PLAY]) pressKey(s.keys[PLAY], s.keyTo[PLAY]);
}

/* PLAY latched down and the reels turning while the tape plays */
function setPlaying(on) {
  if (!st) return;
  st.keyTo[PLAY] = on ? 1 : 0;
  st.spin = on ? 1 : 0;
}

/* a key that goes down and springs back, with its click */
function tapKey(i) {
  const s = st;
  if (!s) return;
  s.keyTo[i] = 1;
  sfx.click(0.5, 1200, 0.06, 100);
  setTimeout(() => { if (st === s && !(i === PLAY && s.spin)) s.keyTo[i] = 0; }, 170);
}

// slow: animation time factor; state(): what is in the deck (both for tests)
const api = window.Boombox = { ok: webglOK, mount, unmount, insertAndPlay, eject, toBox, setDeck, setPlaying, tapKey, FRAME, KEYS: KEYS.xs,
  level: v => { if (st) st.level = v; }, click: () => sfx.click(0.5, 1200, 0.06, 100), preload: () => webglOK() && loadModel().catch(() => {}), slow: 1,
  state: () => st && { box: +st.box.toFixed(2), cassette: !!st.cassette, keys: st.keys.map(k => k ? +((k.userData.y0 || 0) - k.position.y).toFixed(3) : 0), door: +(st.door ? st.door.rotation.x : 0).toFixed(2), spin: +st.spin.toFixed(2) } };
document.dispatchEvent(new Event("boombox"));
