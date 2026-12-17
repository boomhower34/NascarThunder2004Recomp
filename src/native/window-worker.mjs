// window-worker.mjs — the game window on a thread of its own (main.mjs --window): the renderer's replay of each frame
// runs here while the game's thread steps the next one, as the browser page did in its own process (on one thread
// the two took turns and races ran slow). Messages: in { t: "deliver", d } (a frame / UI / sound message or a string),
// { t: "http-res", id, r }, { t: "shot", file }, { t: "pads?" }, { t: "store", k, v }, { t: "text-mode", enabled };
// out { t: "send", d } (the page's messages: pads, acks, textInput...), { t: "http", id, url }, { t: "log", m },
// { t: "closed" }, { t: "ready" }, { t: "pads", pads, store }.
import { parentPort, workerData } from "node:worker_threads";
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
  parentPort.on("message", m => {
    if (m.t === "deliver") host.deliver(m.d);
    else if (m.t === "text-mode") host.setTextMode(m.enabled);
    else if (m.t === "pads?") parentPort.postMessage({ t: "pads", pads: host.pads(), store: host.store() });
    else if (m.t === "store" && typeof m.k === "string" && m.k.startsWith("nt04.")) host.setStore(m.k, m.v);
    else if (m.t === "http-res") { const ok = pending.get(m.id); pending.delete(m.id); ok?.(m.r); }
    else if (m.t === "shot") { const [w, h] = host.size(), px = host.readPixels(), out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      writeFileSync(m.file, encodePNG(w, h, out)); parentPort.postMessage({ t: "shot-done", file: m.file }); }
  });
  parentPort.postMessage({ t: "ready" });
}
