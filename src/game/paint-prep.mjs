// paint-prep.mjs — a roster paint made into the game's format and its full-size picture for the renderer, as files in
// roster/paint/.cache (gamecode paintFromFile0 / hdRegister read them): shared by the game thread (a paint needed now)
// and paint-worker.mjs, which makes them ahead of time. Making one is ~0.5 s (the picture decoded, encoded for the game,
// the full-size PNG written); the car select showed each of a car's schemes for the first time that much late.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { createHash } from "node:crypto";
import { threadId } from "node:worker_threads";
import { encodePaint, encodePaintHD, paintSize, paintImages, decodePaint, resize } from "./paint-mmap.mjs";
import { encodePNG } from "./mmap-tex.mjs";
import { decodePNG } from "./png-read.mjs";

// the cache files of one paint: the key from the picture's path, time and size, the cap and the template's bytes
export function paintPaths(tpl, file, fe, cap) {
  const st = statSync(file), kind = fe ? "fe" : "race";
  const key = createHash("sha1").update(`${file}|${st.mtimeMs}|${st.size}|${cap}|`).update(tpl).digest("hex").slice(0, 20);
  const dir = join(dirname(file), ".cache");
  return { key, dir, kind, name: `${basename(file)}.${key}.${kind}${fe ? "" : cap}.bin`, path: join(dir, `${basename(file)}.${key}.${kind}${fe ? "" : cap}.bin`), hd: join(dir, `${basename(file)}.${key}.hd.png`) };
}
const put = (path, bytes) => { mkdirSync(dirname(path), { recursive: true }); const tmp = `${path}.${process.pid}-${threadId}.tmp`; writeFileSync(tmp, bytes); renameSync(tmp, path); };
// the game's paint from a decoded picture
export function encodeFor(tpl, png, cap) { const size = Math.min(paintSize(png.width, png.height), cap);
  return size > 512 ? encodePaintHD(tpl, png.rgba, png.width, png.height, size) : encodePaint(tpl, png.rgba, png.width, png.height); }
// the full-size PNG for a made paint entry, or null when the picture is no bigger than the paint itself
// (a flattened picture takes the paint's alpha, as encodePaint does: part of the car's look)
export function hdPicture(entry, src) {
  const im = paintImages(entry)[0]; if (!im || !src || Math.max(src.width, src.height) <= Math.max(im.w, 724)) return null;
  const size = Math.min(2048, paintSize(src.width, src.height)), top = src.width === size && src.height === size ? Uint8Array.from(src.rgba) : resize(src.rgba, src.width, src.height, size, size);
  let opaque = true; for (let i = 3; i < top.length; i += 4) if (top[i] !== 255) { opaque = false; break; }
  if (opaque) { const t = decodePaint(entry), a = resize(t.rgba, t.width, t.height, size, size); for (let i = 3; i < top.length; i += 4) top[i] = a[i]; }
  return encodePNG(size, size, top);
}
// both files of a paint made if missing (the worker's job; hd: also the full-size picture)
export function preparePaint(tpl, file, fe, cap, hd) {
  const p = paintPaths(tpl, file, fe, cap); let png = null, entry = null;
  const pic = () => (png ??= decodePNG(readFileSync(file)));
  if (!existsSync(p.path)) { entry = encodeFor(tpl, pic(), cap); put(p.path, entry); }
  if (hd && !existsSync(p.hd)) { entry ??= readFileSync(p.path); const b = hdPicture(entry, pic()); if (b) put(p.hd, b); }
  return p;
}
export { put as putFile };
