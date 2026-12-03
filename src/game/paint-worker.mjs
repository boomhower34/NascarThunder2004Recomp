// paint-worker.mjs — makes roster paints' cache files ahead of time (paint-prep.mjs), one at a time, off the game thread
import { parentPort } from "node:worker_threads";
import { preparePaint } from "./paint-prep.mjs";
parentPort.on("message", ({ id, tpl, file, fe, cap, hd }) => {
  try { preparePaint(Buffer.from(tpl.buffer, tpl.byteOffset, tpl.byteLength), file, fe, cap, hd);   // (the paint code reads it as a Buffer)
    parentPort.postMessage({ id }); }
  catch (e) { parentPort.postMessage({ id, error: String(e?.message ?? e) }); }
});
