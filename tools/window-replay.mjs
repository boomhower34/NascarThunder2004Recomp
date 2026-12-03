// window-replay.mjs — plays a recorded renderer stream (length-prefixed IGL2 / UI messages, as the bench recorders
// write) in the game window and saves screenshots: the check that the native window draws what the browser draws.
//   node tools/window-replay.mjs <stream.bin> [out-prefix] [--scale 2]
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startWindowHost } from "../src/native/window-host.mjs";
import { encodePNG } from "../src/game/mmap-tex.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [file, prefix = "window-replay"] = process.argv.slice(2).filter(a => !a.startsWith("--"));
const si = process.argv.indexOf("--scale"), scale = si > 0 ? +process.argv[si + 1] : 2;
const buf = readFileSync(file), msgs = []; for (let o = 0; o + 4 <= buf.length;) { const L = buf.readUInt32LE(o); msgs.push(buf.buffer.slice(buf.byteOffset + o + 4, buf.byteOffset + o + 4 + L)); o += 4 + L; }
console.log(`${msgs.length} messages`);
const store = join(root, "logs", "window-replay-store.json");
writeFileSync(store, JSON.stringify({ "nt04.gfx": JSON.stringify({ aa: 0, scale, af: 8 }) }));
const host = startWindowHost({ width: 1300, height: 976, storeFile: store, query: "?pace=0" });
const shot = name => { const [w, h] = host.size(), px = host.readPixels(), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);   // (GL rows are bottom first)
  writeFileSync(`${prefix}-${name}.png`, encodePNG(w, h, out)); console.log(`saved ${prefix}-${name}.png`); };
let i = 0;
const step = () => {
  if (i < msgs.length) { host.deliver(msgs[i++]); setTimeout(step, i > 60 ? 60 : 15); return; }
  setTimeout(() => { shot("last"); host.close(); process.exit(0); }, 2500);
};
setTimeout(step, 300);
