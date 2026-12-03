// tex-replace.mjs — the game's 3D textures (cars, tracks, crews, sky, effects...) replaced by pictures of the player's,
// drawn by the renderer: the game keeps its own small textures in its memory, the page gets the PNG.
//
// A texture is known by what the game uploads: its size, format and the bytes of its first image (and, for a paletted
// one, its palette): <w>x<h>_<fmt>_<image hash>[_p<palette hash>] (FNV-1a, 8 hex digits each). The names are the same
// in both directions:
//   - collecting (NT04_DUMP_TEXTURES=<folder>, the launcher's "Collect the game's 3D textures while playing"): every
//     texture the game uploads, once, as <key>.png in that folder (exports/game). Paletted textures used with many
//     palettes (the pit box sheet tinted per car) give at most 8 of them.
//   - replacing: textures/game/**/<key>.png (any name that ends in the key, e.g. "tyre_<key>.png"; subfolders allowed),
//     any size (the texture coordinates are 0..1). A picture named without the palette part covers every palette.
//   The launcher's Textures tab upscales the collected ones into textures/game (python/upscale_textures.py --dumped).
// UI pictures have their own overrides (uis-render.mjs); paints go through gamecode's hdRegister.
import { readdirSync, readFileSync, writeFile, mkdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { decodePixels, encodePNG } from "../game/mmap-tex.mjs";

export const fnv8 = u8 => { let h = 0x811c9dc5; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return (h >>> 0).toString(16).padStart(8, "0"); };
const KEY_RE = /(\d+x\d+_[0-9a-f]{1,2}_[0-9a-f]{8})(?:_p([0-9a-f]{8}))?\.png$/i;

export class TexReplace {
  constructor({ roots = [], dump = null, log = () => {} } = {}) {
    this.log = log; this.map = new Map(); this.dump = dump; this.dumped = new Set(); this.palsOf = new Map(); this.queue = [];
    const walk = (d, depth = 0) => { let es = []; try { es = readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) { const p = join(d, e.name);
        if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1); continue; }
        const m = KEY_RE.exec(e.name); if (m) { const k = m[1].toLowerCase() + (m[2] ? `_p${m[2].toLowerCase()}` : ""); if (!this.map.has(k)) this.map.set(k, p); } } };
    for (const r of roots) { const n = this.map.size; walk(r); if (this.map.size > n) log(`3D texture replacements: ${this.map.size - n} from ${r}`); }
    if (dump) { try { mkdirSync(dump, { recursive: true }); for (const f of readdirSync(dump)) { const m = KEY_RE.exec(f); if (m) this.dumped.add(m[1].toLowerCase() + (m[2] ? `_p${m[2].toLowerCase()}` : "")); } } catch {} log(`collecting the game's 3D textures into ${dump}`); }
    this.active = this.map.size > 0 || !!dump;
  }
  // a texture the game just uploaded (level-0 bytes, palette bytes or null): the replacement PNG's bytes, or null;
  // collects it when collecting
  check(w, h, fmt, src, pal) {
    if (!this.active || w < 8 || h < 8) return null;
    const base = `${w}x${h}_${fmt.toString(16)}_${fnv8(src)}`, pk = pal ? `${base}_p${fnv8(pal.subarray(0, Math.min(1024, pal.length)))}` : base;
    if (this.dump && !this.dumped.has(pk)) {
      const n = this.palsOf.get(base) ?? 0;
      if (!pal || n < 8) { this.dumped.add(pk); this.palsOf.set(base, n + 1); this.queue.push({ pk, w, h, fmt, src: Buffer.from(src), pal: pal ? Buffer.from(pal) : null }); }
    }
    const f = this.map.get(pk) ?? (pal ? this.map.get(base) : null); if (!f) return null;
    try { return readFileSync(f); } catch { return null; }
  }
  // collected textures written a few at a time (between frames), so collecting does not stall the game
  pump(ms = 6) {
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < ms) {
      const j = this.queue.shift();
      try { const rgba = decodePixels(j.fmt, j.src, 0, j.w, j.h, j.pal, 0); if (!rgba) continue;
        let any = false; for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) { any = true; break; } if (!any) continue;   // (blank)
        writeFile(join(this.dump, `${j.pk}.png`), encodePNG(j.w, j.h, rgba), () => {}); } catch (e) { this.log(`collect texture ${j.pk}: ${e.message}`); }
    }
  }
}
