// window-host.mjs — runs the browser renderer (src/render/play-client.js) in Node, drawing into the game window
// add-on (nt04-window.c) through webgl-shim.mjs: the same tested renderer code, without a browser tab or the network.
// docs/native-window.md, milestone 2.
//
// The page's surroundings are stood in for here: a document with the elements the page looks up (plain objects;
// the canvas gives the WebGL2 context), window events (keyboard from the SDL window), requestAnimationFrame (one
// callback round per presented frame: vsync paces it), localStorage (a JSON file), createImageBitmap (PNG decoded
// here), a WebSocket that is the game itself (connection object: send() to the game, deliver() from it).
// Sound, controllers and the overlays come in the next steps.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { Worker } from "node:worker_threads";
import { createWebGL2 } from "./webgl-shim.mjs";
import { Overlays, overlayDrawer } from "./window-overlay.mjs";
import { SettingsMenu } from "./window-settings.mjs";
import { decodePNG } from "../game/png-read.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", "..");
const require = createRequire(import.meta.url);

// SDL scancodes -> KeyboardEvent.code (the keys the page's key map uses)
const CODES = (() => { const m = {}; const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"; for (let i = 0; i < 26; i++) m[4 + i] = "Key" + L[i];
  for (let i = 1; i <= 9; i++) m[29 + i] = "Digit" + i; m[39] = "Digit0";
  Object.assign(m, { 40: "Enter", 41: "Escape", 42: "Backspace", 43: "Tab", 44: "Space", 45: "Minus", 46: "Equal", 47: "BracketLeft", 48: "BracketRight", 49: "Backslash",
    51: "Semicolon", 52: "Quote", 53: "Backquote", 54: "Comma", 55: "Period", 56: "Slash", 57: "CapsLock",
    79: "ArrowRight", 80: "ArrowLeft", 81: "ArrowDown", 82: "ArrowUp", 224: "ControlLeft", 225: "ShiftLeft", 226: "AltLeft", 228: "ControlRight", 229: "ShiftRight", 230: "AltRight",
    73: "Insert", 74: "Home", 75: "PageUp", 76: "Delete", 77: "End", 78: "PageDown" });
  for (let i = 1; i <= 12; i++) m[57 + i] = "F" + i;
  for (let i = 1; i <= 9; i++) m[88 + i] = "Numpad" + i; m[98] = "Numpad0"; m[88] = "NumpadEnter";
  return m; })();

// http(url) -> [status, headers, body]: the game's own answers for the page's fetches (main.mjs answer: /movie ...)
export function startWindowHost({ width = 1280, height = 960, title = "NASCAR Thunder 2004", query = "", storeFile = null, onSend = () => {}, log = console.log, vsync = 0, http = null } = {}) {
  const N = require(join(root, "native", `nt04-window-${process.platform}-x64.node`));
  const ok = N.open(width, height, title, join(root, "native"));
  if (ok !== true) throw new Error(`game window: ${ok}`);
  log(`game window: OpenGL ${N.info()}`); N.swapInterval(vsync);   // (in the game: the game paces itself at 60; a blocking swap would hold its thread)
  // the drawing thread (nt04-window.c): OpenGL runs the frame while the page's code makes the next one.
  // NT04_GL_THREAD=0: OpenGL on this thread (as before). (macOS: presents only from the main thread, so off there.)
  const glThread = (process.env.NT04_GL_THREAD ?? (process.platform === "darwin" ? "0" : "1")) !== "0";
  if (process.env.NT04_GL_DEBUG) N.debug(1);   // (tests: the slowest OpenGL command each second on the timing line)
  if (glThread) { const r = N.thread(1); if (r !== true) log(`game window: no drawing thread (${r}); OpenGL runs here`); }
  let [W, H] = N.size();

  const errs = new Set(), report = e => { const k = String(e?.message ?? e); if (!errs.has(k)) { errs.add(k); log(`game window: ${e?.stack ?? e}`); } };
  // ---- a small DOM
  const listeners = new Map(), on = (map, t, f) => { if (!map.has(t)) map.set(t, []); map.get(t).push(f); };
  const elements = new Map();
  const element = (tag = "div", id = "") => {
    const ls = new Map(), kids = [];
    const el = { tagName: tag.toUpperCase(), id, style: {}, dataset: {}, children: kids, childNodes: kids, value: "", checked: false, disabled: false, textContent: "", innerHTML: "", title: "",
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener: (t, f) => on(ls, t, f), removeEventListener() {}, dispatch: (t, e) => (ls.get(t) ?? []).forEach(f => f(e)),
      appendChild: c => { kids.push(c); return c; }, removeChild() {}, remove() {}, insertBefore: c => c, append() {}, prepend() {}, replaceChildren() {},
      querySelector: () => element(), querySelectorAll: () => [], getElementsByTagName: () => [], closest: () => null,
      setAttribute(k, v) { el[k] = v; }, getAttribute: k => el[k] ?? null, focus() {}, blur() {}, click() {}, select() {},
      getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: W, height: H, right: W, bottom: H }),
      get options() { return []; } };
    return el;
  };
  const canvas = element("canvas", "view"); canvas.width = W; canvas.height = H; canvas.clientWidth = W; canvas.clientHeight = H;
  const gl = createWebGL2(N, canvas);
  canvas.getContext = t => (t === "webgl2" ? gl : null);
  elements.set("view", canvas);
  const document = {
    getElementById: i => { if (!elements.has(i)) elements.set(i, element("div", i)); return elements.get(i); },
    createElement: t => element(t), body: element("body"), head: element("head"), documentElement: element("html"),
    addEventListener: (t, f) => on(listeners, "doc:" + t, f), removeEventListener() {}, querySelector: () => element(), querySelectorAll: () => [],
    get hidden() { return false; }, visibilityState: "visible", title,
  };
  // ---- storage (a JSON file instead of the browser's per-site storage)
  let store = {}; try { if (storeFile) store = JSON.parse(readFileSync(storeFile, "utf8")); } catch {}
  let storeDirty = false;
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); storeDirty = true; }, removeItem: k => { delete store[k]; storeDirty = true; } };
  setInterval(() => { if (storeDirty && storeFile) { storeDirty = false; try { mkdirSync(dirname(storeFile), { recursive: true }); writeFileSync(storeFile, JSON.stringify(store)); } catch {} } }, 2000).unref();
  // ---- animation frames: run once per presented frame
  let rafs = [], rafId = 0;
  const requestAnimationFrame = f => { rafs.push(f); return ++rafId; };
  // ---- the connection to the game
  const sockets = [];
  class WebSocket {
    constructor() { this.readyState = 0; this.binaryType = "arraybuffer"; sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0); }
    send(d) { onSend(d); } close() { this.readyState = 3; }
  }
  // ---- images: PNG bytes -> { width, height, data } (webgl-shim's ImageBitmap)
  // (decoded on two threads of their own, and kept: the car select opens the same paints again and again; up to ~1 GB)
  const decoders = [0, 1].map(() => new Worker(new URL("./png-worker.mjs", import.meta.url))), waiting = new Map(); let nextDec = 1;
  for (const d of decoders) { d.unref(); d.on("message", m => { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.bad(new Error(m.error)) : w.ok(m); }); }
  const decoded = new Map(); let decodedBytes = 0;
  const createImageBitmap = async blob => {
    const b = new Uint8Array(await blob.arrayBuffer()); let h = b.length; for (let i = 0; i < b.length; i += 4093) h = Math.imul(h ^ b[i], 16777619);
    const key = `${b.length}:${h >>> 0}`; let p = decoded.get(key);
    if (!p) { p = new Promise((ok, bad) => { const id = nextDec++; waiting.set(id, { ok, bad }); decoders[id & 1].postMessage({ id, bytes: b }, [b.buffer]); });
      decoded.set(key, p); p.then(r => { decodedBytes += r.rgba.length; while (decodedBytes > 1e9 && decoded.size > 1) { const [k0] = decoded.keys(); if (k0 === key) break; decoded.get(k0).then(x => { decodedBytes -= x.rgba.length; }); decoded.delete(k0); } }, () => decoded.delete(key)); }
    const r = await p; return { width: r.width, height: r.height, data: r.rgba, close() {} }; };

  // ---- controllers and wheels (SDL) as the page's Gamepad objects: game controllers in the standard layout (as a
  // browser shows an Xbox pad), other devices (wheels, pedals) raw with ids like Chrome's ("name (Vendor: 046d
  // Product: c262)") and a hat as Chrome's POV axis, so the page's controller and wheel code works unchanged
  // (wheel profiles: set up for the window's own devices on the controls page, main.mjs /controls)
  const SDL2STD = [0, 1, 2, 3, 9, 10, -4, -5, 4, 6, 7, 8, 11, 12, 13, 14, 5];   // standard button -> SDL button (negative: SDL axis as an analog trigger)
  const hatAxis = h => { const d = { 1: -1, 3: -5 / 7, 2: -3 / 7, 6: -1 / 7, 4: 1 / 7, 12: 3 / 7, 8: 5 / 7, 9: 1 }[h]; return d ?? 3.2857; };   // (up, then clockwise; centred 3.29)
  let padCache = null, padAt = -1;
  const gamepads = () => {
    const now = performance.now(); if (padCache && now - padAt < 4) return padCache;
    padAt = now; const list = [];
    for (const [slot, ctl, name, vendor, product, ax, bt, hats] of N.pads()) {
      const hex = v => v.toString(16).padStart(4, "0"), vib = { playEffect: (t, o = {}) => { N.rumble(slot, Math.round((o.strongMagnitude ?? 0) * 65535), Math.round((o.weakMagnitude ?? 0) * 65535), o.duration ?? 250); return Promise.resolve("complete"); }, reset: () => { N.rumble(slot, 0, 0, 0); return Promise.resolve("complete"); } };
      const btn = v => ({ pressed: v > 0.5, touched: v > 0.5, value: v });
      if (ctl) list.push({ id: `${name} (STANDARD GAMEPAD Vendor: ${hex(vendor)} Product: ${hex(product)})`, index: list.length, connected: true, mapping: "standard", timestamp: now, vibrationActuator: vib,
        axes: [ax[0], ax[1], ax[2], ax[3]].map(v => Math.max(-1, v / 32767)), buttons: SDL2STD.map(b => btn(b < 0 ? Math.max(0, ax[-b] / 32767) : bt[b] ? 1 : 0)) });
      else list.push({ id: `${name} (Vendor: ${hex(vendor)} Product: ${hex(product)})`, index: list.length, connected: true, mapping: "", timestamp: now, vibrationActuator: vib,
        axes: [...ax.map(v => Math.max(-1, v / 32767)), ...hats.map(hatAxis)], buttons: bt.map(v => btn(v ? 1 : 0)) });
    }
    return (padCache = list);
  };
  // ---- sound: the game's mixed audio ("IAUD": rate at 4, frames at 12, 16-bit stereo from 16) straight to SDL; the
  // page's volume settings (nt04.audio { volume, muted }; M toggles it there)
  const audioCfg = () => { try { return JSON.parse(localStorage.getItem("nt04.audio")) ?? {}; } catch { return {}; } };
  let audio = audioCfg();
  const playAudio = ab => { const dv = new DataView(ab), rate = dv.getUint32(4, true), n = dv.getUint32(12, true); if (!n) return;
    N.audio(rate, new Int16Array(ab, 16, n * 2), audio.muted ? 0 : (audio.volume ?? 0.7), 120); };
  // fetch: the game's answers, in-process
  const fetch = async (url, opt = {}) => {
    const r = http ? await http(String(url)) : [404, {}, null], [status, headers, body] = r ?? [404, {}, null];   // (from a worker: a reply from the game's thread)
    const bytes = body == null ? Buffer.alloc(0) : typeof body === "string" ? Buffer.from(body) : Buffer.from(body.buffer ?? body, body.byteOffset ?? 0, body.byteLength ?? body.length);
    return { ok: status >= 200 && status < 300, status, headers: { get: k => headers?.[k.toLowerCase()] ?? null },
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), text: async () => bytes.toString(), json: async () => JSON.parse(bytes.toString()) };
  };
  let menu = null;   // (the settings menu, F10: made below)
  const win = {
    document, localStorage, requestAnimationFrame, cancelAnimationFrame: () => {}, WebSocket, createImageBitmap, fetch,
    nt04Audio: (rate, pcm) => N.audio(rate, pcm, audio.muted ? 0 : (audio.volume ?? 0.7), 120),
    location: { host: "window", search: query, href: "nt04://window/" + query, reload() {} },
    navigator: { getGamepads: () => menu?.open ? [] : gamepads(), userAgent: "nt04-window" }   /* (the settings menu takes the controllers while open) */, devicePixelRatio: 1,
    performance, clearTimeout, clearInterval, queueMicrotask, console,
    // (the page's timers: an error in one is reported, not let through to the game's process)
    setTimeout: (f, ms, ...a) => setTimeout(() => { try { f(...a); } catch (e) { report(e); } }, ms),
    setInterval: (f, ms, ...a) => setInterval(() => { try { f(...a); } catch (e) { report(e); } }, ms),
    addEventListener: (t, f) => on(listeners, t, f), removeEventListener() {},
    ResizeObserver: class { observe() {} disconnect() {} }, PerformanceObserver: class { observe() {} disconnect() {} static supportedEntryTypes = []; },
    Blob, URL, URLSearchParams, TextDecoder, TextEncoder, DataView, ArrayBuffer, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array, Int16Array, Int8Array,
    Map, Set, WeakMap, Math, JSON, Date, Promise, Error, Object, Array, Number, String, Boolean, Symbol, RegExp, BigInt, Proxy, Reflect, isFinite, isNaN, parseInt, parseFloat,
    get innerWidth() { return W; }, get innerHeight() { return H; }, screen: { width: 1920, height: 1080 },
    alert: m => log(String(m)), confirm: () => true, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({}),
  };
  win.window = win; win.self = win; win.globalThis = win;
  const context = vm.createContext(win);
  // (the page's import("/ea-mad.mjs"), the menu-video decoder main.mjs serves from src/game: a dynamic import inside
  // a vm script needs an experimental flag, so the call is pointed at this module's import instead)
  win.__nt04Import = spec => { const f = { "/ea-mad.mjs": join(root, "src/game/ea-mad.mjs") }[spec]; return f ? import(pathToFileURL(f).href) : Promise.reject(new Error(`no module ${spec}`)); };
  const src = readFileSync(join(root, "src/render/play-client.js"), "utf8").replace(/\bimport\((["'`])/g, "__nt04Import($1");
  vm.runInContext(src, context, { filename: "play-client.js" });

  // ---- the loop: events -> page, animation callbacks, present (vsync paces it)
  let closed = false, alt = false, full = false;
  const key = (type, sc) => { const code = CODES[sc]; if (!code) return; const e = { type, code, key: code, repeat: false, preventDefault() {}, stopPropagation() {}, target: document.body, ctrlKey: false, shiftKey: false, altKey: false };
    for (const f of listeners.get(type) ?? []) f(e); for (const f of listeners.get("doc:" + type) ?? []) f(e); };
  // ---- the page's HTML overlays, which no browser lays out here (window-overlay.mjs): the race board, the status line (F9)
  const pageReset = context.stateReset;
  let ov = null, ovDraw = null, boardKey = "", statusKey = "", timingKey = "", toastKey = "", showStatus = false;
  const toastText = () => {
    const el = document.body.children.find(e => e.id === "achievementToast");
    return el?.style.display === "block" ? String(el.textContent) : "";
  };
  const drawOverlays = () => {
    if (!ov) { ov = new Overlays(); if (!ov.ok) log("game window: no system font found for the leaderboard (NT04_FONT=<file.ttf>)"); ovDraw = overlayDrawer(gl); }
    if (!ov.ok) return;
    const list = [], board = document.body.children.find(e => e.id === "raceBoard"), px = Math.max(11, Math.min(32, H / 62));
    const html = board && board.style.display !== "none" && !menu?.open ? board.innerHTML : ""   /* (not under the settings menu) */, bk = html && `${px}|${H}|${html}`;
    if (bk !== boardKey) { boardKey = bk; ovDraw.set("board", bk ? ov.board(html, px, H * 0.72) : null); }
    if (boardKey) { const [bw] = ovDraw.size("board"); list.push(["board", W - Math.max(6, W * 0.012) - bw, Math.max(6, H * 0.04)]); }
    const st = showStatus ? String(document.getElementById("status").textContent ?? "") : "", spx = Math.max(10, Math.min(22, H / 72)), sk = st && `${spx}|${st}`;
    if (sk !== statusKey) { statusKey = sk; ovDraw.set("status", sk ? ov.line(st, spx) : null); }
    if (statusKey) { const [, sh] = ovDraw.size("status"); list.push(["status", 8, H - sh - 8]); }
    const tk = showStatus && T.text ? `${spx}|${T.text}` : "";   // (the window's own timing, a line above it)
    if (tk !== timingKey) { timingKey = tk; ovDraw.set("timing", tk ? ov.line(T.text, spx) : null); }
    if (timingKey) { const [, sh] = ovDraw.size("status"), [, th] = ovDraw.size("timing"); list.push(["timing", 8, H - sh - th - 12]); }
    const text = toastText(), tkey = text && `${H}|${text}`;
    if (tkey !== toastKey) { toastKey = tkey; ovDraw.set("toast", tkey ? ov.line(text, Math.max(14, Math.min(28, H / 48))) : null); }
    if (toastKey) { const [tw] = ovDraw.size("toast"); list.push(["toast", (W - tw) / 2, Math.max(8, H * 0.05)]); }
    if (menu.open) {
      if (menu.dirty && (performance.now() - menuAt > 33 || menuKey !== `${W}x${H}`)) { menu.dirty = false; menuAt = performance.now(); menuKey = `${W}x${H}`; ovDraw.set("menu", menu.render(W, H)); }
      const [mw, mh] = ovDraw.size("menu"); if (mw) list.push(["menu", (W - mw) / 2, (H - mh) / 2]); menuShown = true;
    } else if (menuShown) { menuShown = false; ovDraw.set("menu", null); }
    if (list.length) { ovDraw.draw(list, W, H); pageReset?.(); }
  };
  // ---- the settings menu (F10): its settings are the page's own (the store, as setStore below)
  const grab = (name, open, close) => { const i = src.indexOf(`const ${name} = `); if (i < 0) return null; let d = 0; const j = src.indexOf(open, i);
    for (let k = j; k < src.length; k++) { if (src[k] === open) d++; else if (src[k] === close && !--d) { try { return new Function(`return ${src.slice(j, k + 1)}`)(); } catch { return null; } } } return null; };
  const setFull = on => { full = on; N.fullscreen(full); [W, H] = N.size(); canvas.width = W; canvas.height = H; canvas.clientWidth = W; canvas.clientHeight = H; for (const f of listeners.get("resize") ?? []) f({}); if (menu) menu.dirty = true; };
  const sendKey = code => { const sc = +Object.keys(CODES).find(c => CODES[c] === code); if (sc) { key("keydown", sc); key("keyup", sc); } };
  let menuAt = 0, menuKey = "", menuShown = false;
  menu = new SettingsMenu({ get ov() { if (!ov) { ov = new Overlays(); ovDraw = overlayDrawer(gl); } return ov; },
    get: k => store[k] ?? null, set: (k, v) => api.setStore(k, v), pads: () => gamepads(), sendKey,
    fullscreen: () => full, setFullscreen: setFull, status: () => showStatus, setStatus: on => { showStatus = on; },
    defaults: grab("DEFAULT_KEYS", "{", "}") ?? {}, inputs: grab("CONTROLS", "[", "]") ?? ["A", "B", "X", "Y", "BLACK", "WHITE", "LT", "RT", "UP", "DOWN", "LEFT", "RIGHT", "START", "BACK"] });
  // (slow steps of the window's own thread: over 60 ms they go to logs/hitches.log as the page's hitches do;
  // NT04_WINDOW_PROF=<ms> also prints each one longer than that)
  const profMs = +(process.env.NT04_WINDOW_PROF ?? 0); let slowAt = 0;
  const slow = (what, ms, what2, ms2 = 0) => {
    const t = ms + ms2; if (t < 25) return;
    const text = `${what} ${ms.toFixed(0)} ms${what2 ? `, ${what2} ${ms2.toFixed(0)} ms` : ""}`;
    if (profMs && t >= profMs) log(`game window: ${text}`);
    if (t >= 60 && performance.now() - slowAt > 250) { slowAt = performance.now(); try { onSend(JSON.stringify({ t: "hitch", gap: Math.round(t), text: `window thread: ${text}${typeof T !== "undefined" && T.on && T.text ? ` | last second: ${T.text}` : ""}`, frame: 0 })); } catch {} } };
  { const ti = gl.texImage2D, gm = gl.generateMipmap;
    gl.texImage2D = (...a) => { const t0 = performance.now(); const r = ti(...a); const w = a.length === 6 ? a[5].width : a[3]; slow(`texImage2D ${w}`, performance.now() - t0); return r; };
    gl.generateMipmap = t => { const t0 = performance.now(); gm(t); slow("generateMipmap", performance.now() - t0); }; }
  const keyDown = a => {
    if (a === 226 || a === 230) alt = true;
    if (a === 68 || (a === 40 && alt)) { setFull(!full); return; }   // (F11 / Alt+Enter: full screen)
    if (a === 67 && menu) { menu.toggle(); return; }   // (F10: the settings menu, window-settings.mjs)
    if (menu?.open) { menu.key(CODES[a]); return; }   // (the menu has the keyboard while open)
    if (a === 66) showStatus = !showStatus;   // (F9: the status line)
    key("keydown", a); if (a === 16) audio = audioCfg();   // (M: the page's mute toggle writes nt04.audio)
  };
  // ---- where a frame's time goes (shown on the F9 status line): the page's own code vs time inside OpenGL calls
  // (by function) vs the present; measured only while the status line is up
  const T = { on: false, gl: 0, deliver: 0, by: new Map(), sec: { t: performance.now(), n: 0, frame: 0, frameMax: 0, gl: 0, glMax: 0, present: 0, by: new Map() }, text: "" };
  { const KEEP = /^(create|get|is|check|delete|finish)/;
    for (const k of Object.keys(gl)) { const f = gl[k]; if (typeof f !== "function" || KEEP.test(k) || k.startsWith("__")) continue;
      gl[k] = (...a) => { if (!T.on) return f(...a); const t0 = performance.now(); try { return f(...a); } finally { const d = performance.now() - t0; T.gl += d; T.by.set(k, (T.by.get(k) ?? 0) + d); } }; } }
  const timingFrame = (frame, present) => {
    if (T.reset) { T.reset = false; N.stats(); }   // (the add-on's counts from when the line came up)
    const S = T.sec; S.n++; S.frame += frame; S.frameMax = Math.max(S.frameMax, frame); S.gl += T.gl; S.glMax = Math.max(S.glMax, T.gl); S.present += present;
    for (const [k, v] of T.by) S.by.set(k, (S.by.get(k) ?? 0) + v); T.gl = 0; T.by.clear();
    const now = performance.now(); if (now - S.t < 1000) return;
    const n = Math.max(1, S.n), top = [...S.by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${(v / n).toFixed(1)}`).join(", ");
    // (the GL calls here only record commands: OpenGL's own time is the add-on's, on its thread or in the present)
    const [gf, gx, gs, gw, gm, th, dop, dms] = N.stats(), m = Math.max(1, gf);
    T.text = `window ${S.n} fps: page ${(S.frame / n).toFixed(1)} ms (max ${S.frameMax.toFixed(0)}) = code ${((S.frame - S.gl) / n).toFixed(1)} + calls ${(S.gl / n).toFixed(1)} [${top}] | `
      + `OpenGL${th ? " thread" : ""} ${(gx / m).toFixed(1)} ms (max ${gm.toFixed(0)}) + present ${(gs / m).toFixed(1)} | waited ${(gw / n).toFixed(1)} ms${dop ? ` | slowest op ${dop} ${dms.toFixed(1)} ms` : ""}`;
    Object.assign(S, { t: now, n: 0, frame: 0, frameMax: 0, gl: 0, glMax: 0, present: 0 }); S.by.clear();
  };
  const P = { n: 0, gap: 0, last: 0, tickGap: 0, work: 0, pres: 0, at: null, lastTick: 0, lastWork: 0, lastPres: 0 };   // (+ the worst gap's parts: perf.log)   // (presents per second and the longest gap between two: perf() for logs/perf.log)
  // vsync (Graphics "Sync to the monitor", nt04.gfx.vsync): presents wait for the screen's refresh on the drawing
  // thread (not the game's or the page's: the page blocks only when two presents are already waiting), so each frame
  // is on screen for whole refreshes. Off: presented when drawn (the game's 60 against the screen's refresh showed as
  // one frame a second held 1.4 frames long, perf.log "longest gap" ~22 ms).
  let gfxSeen = null;
  const vsyncCheck = () => { const g = store["nt04.gfx"] ?? null; if (g === gfxSeen) return; gfxSeen = g;
    let on = vsync ? 1 : 0; try { const v = JSON.parse(g ?? "null")?.vsync; if (v !== undefined) on = v ? 1 : 0; } catch {}
    N.swapInterval(on); };
  const tick = () => {
    if (closed) return;
    const tickAt = performance.now(), tg = P.lastTick ? tickAt - P.lastTick : 0; P.lastTick = tickAt; if (tg > P.tickGap) P.tickGap = tg;
    vsyncCheck();
    for (const [t, a, b] of N.poll()) {
      if (t === 1) { closed = true; api.onClose?.(); N.close(); return; }
      if (t === 2) keyDown(a);
      else if (t === 3) { if (a === 226 || a === 230) alt = false; key("keyup", a); }
      else if (t === 4) { W = a; H = b; canvas.width = W; canvas.height = H; canvas.clientWidth = W; canvas.clientHeight = H; for (const f of listeners.get("resize") ?? []) f({}); }
    }
    const now = performance.now(), fs = rafs; rafs = [];
    for (const f of fs) { try { f(now); } catch (e) { report(e); } }
    try { menu.tick(now); } catch (e) { report(e); }
    // the menu changed (or closed) while the page draws nothing (a still screen): the last picture again, with it
    if (!gl.__drawn && ((menu.open ? menu.dirty && now - menuAt > 33 : menuShown) || toastText() !== (toastKey ? toastKey.slice(toastKey.indexOf("|") + 1) : ""))) { try { context.show?.(); } catch (e) { report(e); } gl.__drawn = 1; }
    const t1 = performance.now();
    const drew = !!gl.__drawn, glAtT1 = T.gl;   // (the overlays' own calls after this are not the page's)
    const work = t1 - now; if (work > P.work) P.work = work;
    if (gl.__drawn) { try { drawOverlays(); } catch (e) { report(e); } gl.__drawn = 0; const p0 = performance.now(); gl.__present(); const pt = performance.now(), pd = pt - p0; if (pd > P.pres) P.pres = pd; P.n++;
      if (P.last && pt - P.last > P.gap) { P.gap = pt - P.last; P.at = { work: Math.round(work), pres: Math.round(pd), prevPres: Math.round(P.lastPres), tick: Math.round(tg) }; } P.last = pt; P.lastPres = pd; }   // (only when something was drawn: a swap per pass would busy the thread)
    T.on = showStatus; if (T.on && drew) { const p = performance.now() - t1; T.gl = glAtT1; timingFrame(t1 - now + T.deliver, p); T.deliver = 0; } else if (!T.on) { T.gl = 0; T.by.clear(); T.deliver = 0; T.reset = true; }
    slow("frame", t1 - now, "present", performance.now() - t1);
    setTimeout(tick, 2);
  };
  setImmediate(tick);
  // (tests: NT04_WINDOW_KEYS="<ms>:<KeyboardEvent.code>,..." presses those keys at those times after the window opens)
  for (const k of (process.env.NT04_WINDOW_KEYS ?? "").split(",").filter(Boolean)) { const [ms, code] = k.split(":"), sc = +Object.keys(CODES).find(c => CODES[c] === code);
    if (sc) { setTimeout(() => { log(`game window: test key ${code}`); keyDown(sc); }, +ms); setTimeout(() => key("keyup", sc), +ms + 120); } }
  const api = {
    perf: () => { let page = null; try { page = JSON.parse(vm.runInContext("typeof perfPage === 'function' ? perfPage() : 'null'", context)); } catch {}
      const r = { fps: P.n, gap: Math.round(P.gap), worst: P.at, maxWork: Math.round(P.work), maxPres: Math.round(P.pres), maxTick: Math.round(P.tickGap), page };
      P.n = 0; P.gap = 0; P.at = null; P.work = P.pres = P.tickGap = 0; return r; },
    // a message from the game: a string, or bytes (Uint8Array / Buffer / ArrayBuffer; the page wants an ArrayBuffer of its own)
    deliver: data => { if (typeof data !== "string" && !(data instanceof ArrayBuffer)) { const u = data instanceof Uint8Array ? data : new Uint8Array(data); data = u.byteOffset === 0 && u.byteLength === u.buffer.byteLength && !(u.buffer instanceof SharedArrayBuffer) ? u.buffer : u.slice().buffer; }
      // (an error in the page's handling must not stop the game: it is reported once per kind)
      if (typeof data !== "string" && data.byteLength >= 16 && new DataView(data).getUint32(0, true) === 0x44554149) { try { playAudio(data); } catch (e) { report(e); } return; }   // ("IAUD": played here)
      const t0 = performance.now();
      for (const s of sockets) if (s.readyState === 1) try { s.onmessage?.({ data }); } catch (e) { report(e); }
      if (T.on) T.deliver += performance.now() - t0;   // (messages handled on arrival: the UI, its redraw)
      slow(typeof data === "string" ? "msg " + data.slice(0, 24).replace(/\s+/g, " ") : "bin " + (data.byteLength / 1048576).toFixed(1) + " MB", performance.now() - t0); },
    readPixels: () => gl.__readPixels(), size: () => [W, H], timing: () => T.text, __eval: code => vm.runInContext(code, context),   // (__eval: tests and tools)
    close: () => { closed = true; N.close(); }, onClose: null,
    // the controls page (main.mjs /controls): the window's own devices as the page sees them, and its settings
    pads: () => gamepads().map(gp => ({ id: gp.id, mapping: gp.mapping, axes: gp.axes.map(v => Math.round(v * 1000) / 1000), buttons: gp.buttons.map(b => b.pressed ? 1 : 0) })),
    store: () => Object.fromEntries(Object.entries(store).filter(([k]) => k !== "nt04.shaderCache")),   // (not the shader cache: large, and the page's own)
    // a setting changed there: stored, and told to the page as another tab's change would be (a "storage" event)
    setStore: (k, v) => { if (v == null) delete store[k]; else store[k] = String(v); storeDirty = true;
      if (k === "nt04.audio") audio = audioCfg();
      for (const f of listeners.get("storage") ?? []) try { f({ key: k, newValue: v == null ? null : String(v), storageArea: localStorage }); } catch (e) { report(e); } },
  };
  return api;
}
