// window-test.mjs — checks the game window add-on on this computer: opens the native window (SDL2 + OpenGL 3.3),
// prints the OpenGL version and graphics card, fades through colours and logs keys and controller input until the
// window is closed (or 20 s pass).   node tools/window-test.mjs
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const w = require(join(root, "native", `nt04-window-${process.platform}-x64.node`));
const r = w.open(1280, 960, "NASCAR Thunder 2004 — window test", join(root, "native"));   // (SDL2.dll beside the add-on on Windows)
if (r !== true) { console.log(`could not open the window: ${r}`); process.exit(1); }
console.log(`OpenGL: ${w.info()}  drawable ${w.size().join(" x ")}`);
const t0 = Date.now(); let done = false, frames = 0;
const tick = () => {
  for (const [t, a, b] of w.poll()) {
    if (t === 1) done = true;
    else if (t === 2) console.log(`key down, scancode ${a}`);
    else if (t === 4) console.log(`resized to ${a} x ${b}`);
    else if (t === 5) console.log(`controller ${a >> 8} button ${a & 255} ${b ? "down" : "up"}`);
    else if (t === 6 && Math.abs(b) > 8000) console.log(`controller ${a >> 8} axis ${a & 255} = ${b}`);
  }
  const s = (Date.now() - t0) / 1000; w.clear(0.5 + 0.5 * Math.sin(s), 0.5 + 0.5 * Math.sin(s * 1.3 + 2), 0.5 + 0.5 * Math.sin(s * 0.7 + 4)); w.present(); frames++;
  if (done || s > 20) { console.log(`${frames} frames in ${s.toFixed(1)} s (${(frames / s).toFixed(0)} fps with vsync)`); w.close(); return; }
  setImmediate(tick);
};
tick();
