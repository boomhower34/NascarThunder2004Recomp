// window-worker.mjs — the game window on a thread of its own (main.mjs --window): the renderer's replay of each frame
// runs here while the game's thread steps the next one, as the browser page did in its own process (on one thread
// the two took turns and races ran slow). Messages: in { t: "deliver", d } (a frame / UI / sound message or a string),
// { t: "http-res", id, r }, { t: "shot", file }, { t: "pads?" }, { t: "store", k, v }; out { t: "send", d } (the page's messages: pads, acks...),
// { t: "http", id, url }, { t: "log", m }, { t: "closed" }, { t: "ready" }, { t: "pads", pads, store }.
import { parentPort, workerData } from "node:worker_threads";
import { PerformanceObserver, monitorEventLoopDelay } from "node:perf_hooks";
import { writeFileSync } from "node:fs";
import { startWindowHost } from "./window-host.mjs";
import { encodePNG } from "../game/mmap-tex.mjs";

const log = m => parentPort.postMessage({ t: "log", m: String(m) });
const pending = new Map(); let nextId = 1;
const http = url => new Promise(ok => { const id = nextId++; pending.set(id, ok); parentPort.postMessage({ t: "http", id, url }); });
let host;
try { host = startWindowHost({ ...workerData, log, http, onSend: d => parentPort.postMessage({ t: "send", d }) }); }
catch (e) { log(`game window: ${e.message}`); parentPort.postMessage({ t: "failed", m: e.message }); }
if (host) {
  host.onClose = () => parentPort.postMessage({ t: "closed" });
  // (perf.log: this thread's garbage collections, the longest message handling, and event-loop delay, each second)
  const G = { n: 0, ms: 0, max: 0, kind: "", msg: 0, msgKind: "" };
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { G.n++; G.ms += e.duration; if (e.duration > G.max) { G.max = e.duration; G.kind = ["", "minor", "major", "", "incremental", "", "", "", "weak"][e.detail?.kind ?? e.kind] || String(e.detail?.kind ?? e.kind); } } }).observe({ entryTypes: ["gc"] }); } catch {}
  const eld = monitorEventLoopDelay({ resolution: 2 }); eld.enable();
  parentPort.on("message", m => { const t0 = performance.now(); try { onMsg(m); } finally { const d = performance.now() - t0; if (d > G.msg) { G.msg = d; G.msgKind = m?.t === "deliver" ? (typeof m.d === "string" ? "text" : `deliver ${(m.d.byteLength / 1024) | 0} KB`) : m?.t; } } });
  const onMsg = m => {
    if (m.t === "deliver") host.deliver(m.d);
    else if (m.t === "pads?") parentPort.postMessage({ t: "pads", pads: host.pads(), store: host.store() });
    else if (m.t === "store" && typeof m.k === "string" && m.k.startsWith("nt04.")) host.setStore(m.k, m.v);
    else if (m.t === "http-res") { const ok = pending.get(m.id); pending.delete(m.id); ok?.(m.r); }
    else if (m.t === "shot") { const [w, h] = host.size(), px = host.readPixels(), out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      writeFileSync(m.file, encodePNG(w, h, out)); parentPort.postMessage({ t: "shot-done", file: m.file }); }
  };
  parentPort.postMessage({ t: "ready" });
  setInterval(() => { try { parentPort.postMessage({ t: "perf", ...host.perf(), gc: { n: G.n, ms: Math.round(G.ms), max: Math.round(G.max), kind: G.kind }, msgMax: Math.round(G.msg), msgKind: G.msgKind, loopMax: Math.round(eld.max / 1e6) }); } catch {}
    G.n = G.ms = G.max = G.msg = 0; G.kind = G.msgKind = ""; eld.reset(); }, 1000).unref?.();
}
