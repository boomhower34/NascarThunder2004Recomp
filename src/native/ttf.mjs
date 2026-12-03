// ttf.mjs — TrueType text for the game window's own overlays (window-overlay.mjs): a system font read at run time
// (Segoe UI / Arial on Windows, DejaVu / Liberation elsewhere; NT04_FONT=<file.ttf> another), glyph outlines
// (glyf, simple and compound) flattened and filled with exact coverage (accumulated signed area), glyphs cached per
// size. No font ships with the game.
import { readFileSync, existsSync } from "node:fs";

const CANDIDATES = {
  regular: ["C:\\Windows\\Fonts\\segoeui.ttf", "C:\\Windows\\Fonts\\arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/TTF/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf", "/Library/Fonts/Arial.ttf"],
  bold: ["C:\\Windows\\Fonts\\segoeuib.ttf", "C:\\Windows\\Fonts\\arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial Bold.ttf"],
};
export function systemFont(weight = "regular") {
  const env = weight === "bold" ? process.env.NT04_FONT_BOLD ?? process.env.NT04_FONT : process.env.NT04_FONT;
  for (const f of [env, ...CANDIDATES[weight]].filter(Boolean)) { try { if (existsSync(f)) return new Font(readFileSync(f)); } catch {} }
  return null;
}

export class Font {
  constructor(buf) {
    const b = this.b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength), n = b.readUInt16BE(4), t = this.t = {};
    for (let i = 0; i < n; i++) { const o = 12 + i * 16; t[b.toString("latin1", o, o + 4)] = b.readUInt32BE(o + 8); }
    if (!t.glyf || !t.loca || !t.cmap) throw new Error("not a TrueType outline font");
    this.upm = b.readUInt16BE(t.head + 18); this.longLoca = b.readInt16BE(t.head + 50) === 1;
    this.asc = b.readInt16BE(t.hhea + 4); this.desc = b.readInt16BE(t.hhea + 6); this.nhm = b.readUInt16BE(t.hhea + 34);
    this.cmap = this.readCmap(); this.cache = new Map();
  }
  readCmap() {
    const b = this.b, c = this.t.cmap, n = b.readUInt16BE(c + 2); let best = -1, fmt = 0;
    for (let i = 0; i < n; i++) { const pid = b.readUInt16BE(c + 4 + i * 8), eid = b.readUInt16BE(c + 6 + i * 8), off = c + b.readUInt32BE(c + 8 + i * 8), f = b.readUInt16BE(off);
      if ((pid === 3 && (eid === 1 || eid === 10)) || pid === 0) { if (f === 12 && fmt !== 12) { best = off; fmt = 12; } else if (f === 4 && !fmt) { best = off; fmt = 4; } } }
    const map = new Map(); if (best < 0) return map;
    if (fmt === 12) { const ng = b.readUInt32BE(best + 12); for (let i = 0; i < ng; i++) { const o = best + 16 + i * 12, s = b.readUInt32BE(o), e = b.readUInt32BE(o + 4), g = b.readUInt32BE(o + 8); if (e - s < 70000) for (let k = s; k <= e; k++) map.set(k, g + k - s); } return map; }
    const seg = b.readUInt16BE(best + 6) / 2, ends = best + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
    for (let i = 0; i < seg; i++) { const e = b.readUInt16BE(ends + i * 2), s = b.readUInt16BE(starts + i * 2), d = b.readInt16BE(deltas + i * 2), ro = b.readUInt16BE(ranges + i * 2);
      for (let k = s; k <= e && k !== 0xffff; k++) { let g; if (!ro) g = (k + d) & 0xffff; else { const at = ranges + i * 2 + ro + (k - s) * 2; g = b.readUInt16BE(at); if (g) g = (g + d) & 0xffff; } if (g) map.set(k, g); } }
    return map;
  }
  glyphIndex(cp) { return this.cmap.get(cp) ?? 0; }
  advance(g) { const b = this.b, h = this.t.hmtx; return b.readUInt16BE(h + 4 * Math.min(g, this.nhm - 1)); }
  // contours of glyph g: [[{x, y, on}...]...] in font units
  contours(g, depth = 0) {
    const b = this.b, loca = this.t.loca, at = this.longLoca ? [b.readUInt32BE(loca + g * 4), b.readUInt32BE(loca + g * 4 + 4)] : [b.readUInt16BE(loca + g * 2) * 2, b.readUInt16BE(loca + g * 2 + 2) * 2];
    if (at[1] <= at[0]) return []; let o = this.t.glyf + at[0]; const nc = b.readInt16BE(o); o += 10;
    if (nc < 0) {   // compound: parts with offsets (scale ignored but for the simple 2x2 cases)
      if (depth > 4) return []; const out = []; let flags;
      do { flags = b.readUInt16BE(o); const gi = b.readUInt16BE(o + 2); o += 4; let dx, dy;
        if (flags & 1) { dx = b.readInt16BE(o); dy = b.readInt16BE(o + 2); o += 4; } else { dx = b.readInt8(o); dy = b.readInt8(o + 1); o += 2; }
        let a = 1, bb = 0, c = 0, d = 1; const f2 = p => b.readInt16BE(p) / 16384;
        if (flags & 8) { a = d = f2(o); o += 2; } else if (flags & 0x40) { a = f2(o); d = f2(o + 2); o += 4; } else if (flags & 0x80) { a = f2(o); bb = f2(o + 2); c = f2(o + 4); d = f2(o + 6); o += 8; }
        for (const ct of this.contours(gi, depth + 1)) out.push(ct.map(p => ({ x: p.x * a + p.y * c + dx, y: p.x * bb + p.y * d + dy, on: p.on })));
      } while (flags & 0x20);
      return out;
    }
    const ends = []; for (let i = 0; i < nc; i++) { ends.push(b.readUInt16BE(o)); o += 2; }
    const np = nc ? ends[nc - 1] + 1 : 0; o += 2 + b.readUInt16BE(o);
    const fl = []; while (fl.length < np) { const f = b[o++]; fl.push(f); if (f & 8) { let r = b[o++]; while (r--) fl.push(f); } }
    const xs = [], ys = []; let v = 0;
    for (const f of fl) { if (f & 2) { const d = b[o++]; v += f & 16 ? d : -d; } else if (!(f & 16)) { v += b.readInt16BE(o); o += 2; } xs.push(v); }
    v = 0; for (const f of fl) { if (f & 4) { const d = b[o++]; v += f & 32 ? d : -d; } else if (!(f & 32)) { v += b.readInt16BE(o); o += 2; } ys.push(v); }
    const out = []; let s = 0; for (const e of ends) { const ct = []; for (let i = s; i <= e; i++) ct.push({ x: xs[i], y: ys[i], on: !!(fl[i] & 1) }); out.push(ct); s = e + 1; }
    return out;
  }
  // a glyph at px size: { w, h, ox, oy (bitmap's top-left from the pen at the baseline), adv, a (coverage 0..255) }
  glyph(cp, px) {
    const k = cp * 4096 + Math.round(px * 8); let r = this.cache.get(k); if (r) return r;
    const g = this.glyphIndex(cp), s = px / this.upm, adv = this.advance(g) * s, cts = this.contours(g);
    const lines = [];
    for (const ct of cts) {   // quadratic B-splines -> line segments
      if (!ct.length) continue; let start = ct.findIndex(p => p.on), pts;
      if (start < 0) { const a = ct[0], b2 = ct[1] ?? a; pts = [{ x: (a.x + b2.x) / 2, y: (a.y + b2.y) / 2, on: true }, ...ct]; start = 0; } else pts = [...ct.slice(start), ...ct.slice(0, start)];
      pts.push(pts[0]); let cur = pts[0];
      for (let i = 1; i < pts.length; i++) { const p = pts[i];
        if (p.on) { lines.push([cur.x, cur.y, p.x, p.y]); cur = p; continue; }
        let nx = pts[i + 1] ?? pts[0]; const end = nx.on ? nx : { x: (p.x + nx.x) / 2, y: (p.y + nx.y) / 2 }; if (nx.on) i++;
        const len = Math.hypot(end.x - cur.x, end.y - cur.y) * s, steps = Math.max(2, Math.min(16, Math.ceil(Math.sqrt(len) * 1.5)));
        let px0 = cur.x, py0 = cur.y; for (let k2 = 1; k2 <= steps; k2++) { const t = k2 / steps, u = 1 - t, x = u * u * cur.x + 2 * u * t * p.x + t * t * end.x, y = u * u * cur.y + 2 * u * t * p.y + t * t * end.y; lines.push([px0, py0, x, y]); px0 = x; py0 = y; }
        cur = end; }
    }
    if (!lines.length) { r = { w: 0, h: 0, ox: 0, oy: 0, adv, a: null }; this.cache.set(k, r); return r; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [a, b2, c, d] of lines) { x0 = Math.min(x0, a, c); x1 = Math.max(x1, a, c); y0 = Math.min(y0, b2, d); y1 = Math.max(y1, b2, d); }
    const L = Math.floor(x0 * s) - 1, T = Math.floor(-y1 * s) - 1, w = Math.ceil(x1 * s) - L + 2, h = Math.ceil(-y0 * s) - T + 2;
    const acc = new Float32Array(w * h + 3);
    for (const [a, b2, c, d] of lines) line(acc, w, h, a * s - L, -b2 * s - T, c * s - L, -d * s - T);
    const out = new Uint8Array(w * h); let sum = 0; for (let i = 0; i < w * h; i++) { sum += acc[i]; out[i] = Math.min(255, Math.abs(sum) * 255 + 0.5); }
    r = { w, h, ox: L, oy: T, adv, a: out }; this.cache.set(k, r); return r;
  }
  measure(text, px) { let x = 0; for (const ch of text) x += this.glyph(ch.codePointAt(0), px).adv; return x; }
}
// one edge into the coverage accumulator (font-rs's method: area to the right of the edge, per pixel)
function line(acc, w, h, x0, y0, x1, y1) {
  if (y0 === y1) return; let dir = 1; if (y0 > y1) { dir = -1; [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
  const dxdy = (x1 - x0) / (y1 - y0); let x = x0; if (y0 < 0) x -= y0 * dxdy;
  const put = (i, v) => { if (i >= 0 && i < acc.length) acc[i] += v; };
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    const ls = y * w, dy = Math.min(y + 1, y1) - Math.max(y, y0), xn = x + dxdy * dy, d = dy * dir;
    const xa = Math.min(x, xn), xb = Math.max(x, xn), xaf = Math.floor(xa), xai = Math.max(0, Math.min(w - 1, xaf)), xbc = Math.ceil(xb), xbi = Math.max(0, Math.min(w, xbc));
    if (xbi <= xai + 1) { const xm = 0.5 * (x + xn) - xai; put(ls + xai, d - d * xm); put(ls + xai + 1, d * xm); }
    else { const sl = 1 / (xb - xa), x0f = xa - xaf, a0 = 0.5 * sl * (1 - x0f) * (1 - x0f), x1f = xb - xbc + 1, am = 0.5 * sl * x1f * x1f;
      put(ls + xai, d * a0);
      if (xbi === xai + 2) put(ls + xai + 1, d * (1 - a0 - am));
      else { const a1 = sl * (1.5 - x0f); put(ls + xai + 1, d * (a1 - a0)); for (let xi = xai + 2; xi < xbi - 1; xi++) put(ls + xi, d * sl); const a2 = a1 + (xbi - xai - 3) * sl; put(ls + xbi - 1, d * (1 - a2 - am)); }
      put(ls + xbi, d * am); }
    x = xn;
  }
}
