// png-worker.mjs — decodes the full-size pictures (texpng) for the game window off its drawing thread
import { parentPort } from "node:worker_threads";
import { decodePNG } from "../game/png-read.mjs";
parentPort.on("message", ({ id, bytes }) => {
  try { const p = decodePNG(Buffer.from(bytes)); const rgba = p.rgba instanceof Uint8Array ? p.rgba : new Uint8Array(p.rgba);
    const own = rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength ? rgba : rgba.slice();
    parentPort.postMessage({ id, width: p.width, height: p.height, rgba: own }, [own.buffer]); }
  catch (e) { parentPort.postMessage({ id, error: String(e?.message ?? e) }); }
});
