// window-overlay.mjs — the page's HTML overlays drawn in the game window, which has no browser to lay them out: the
// race leaderboard (play-client.js raceBoard: F4 shows / hides, F6 next tab) read from the markup the page writes,
// laid out here with its stylesheet's sizes and colours, filled on the CPU with a system font (ttf.mjs) and drawn as
// a texture over the picture; and the page's status line (F9).
import { systemFont } from "./ttf.mjs";

// ---- the markup: a small tolerant parser for what raceBoard writes (div / span / table / tr / td / br, class, style)
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'" };
const dec = t => t.replace(/&(#?\w+);/g, (m, e) => ENT[e] ?? (e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : m));
export function parseHTML(html) {
  const root = { tag: "root", cls: [], style: "", kids: [] }, stack = [root];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (m[4] !== undefined) { stack.at(-1).kids.push({ text: dec(m[4]) }); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { const i = stack.findLastIndex(n => n.tag === tag); if (i > 0) stack.length = i; continue; }
    const attr = k => (m[3].match(new RegExp(`${k}="([^"]*)"`)) ?? [])[1] ?? "";
    const n = { tag, cls: attr("class").split(/\s+/).filter(Boolean), style: attr("style"), colspan: +attr("colspan") || 1, kids: [] };
    stack.at(-1).kids.push(n); if (tag !== "br") stack.push(n);
  }
  return root;
}
const textOf = n => n.text ?? n.kids.map(textOf).join("");
const has = (n, c) => n.cls?.includes(c);
const styleOf = (n, k) => (n.style.match(new RegExp(`${k}\\s*:\\s*([^;]+)`)) ?? [])[1]?.trim();

// ---- colours
export function rgba(c) {
  if (!c) return null; let m;
  if ((m = c.match(/^#([0-9a-f]{3})$/i))) return [...m[1]].map(h => parseInt(h + h, 16)).concat(1);
  if ((m = c.match(/^#([0-9a-f]{6})$/i))) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  if ((m = c.match(/rgba?\(([^)]+)\)/))) { const v = m[1].split(",").map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; }
  return null;
}
const C = { bg: rgba("rgba(8,10,14,.82)"), border: rgba("rgba(255,255,255,.12)"), text: rgba("#e8e8e8"), white: rgba("#fff"), dim: rgba("#9aa"), yellow: rgba("#ffd24a"), gap: rgba("#bbb"),
  up: rgba("#6fdc8c"), dn: rgba("#ff7a6b"), me: rgba("rgba(255,210,74,.18)"), tabOn: rgba("rgba(255,255,255,.14)"), sep: rgba("#667"), ft: rgba("#778"),
  tag: rgba("#2e6bd6"), tagFin: rgba("#eee"), tagLed: rgba("#6b5a14"), dark: rgba("#111") };

// ---- an RGBA picture to draw into
export class Pic {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Uint8Array(w * h * 4); }
  blend(o, c, a) { const p = this.px, sa = a * c[3], da = p[o + 3] / 255, oa = sa + da * (1 - sa); if (oa <= 0) return;
    for (let k = 0; k < 3; k++) p[o + k] = (c[k] * sa + p[o + k] * da * (1 - sa)) / oa; p[o + 3] = oa * 255; }
  rect(x, y, w, h, c, r = 0) {
    if (!c) return; const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y)), x1 = Math.min(this.w, Math.ceil(x + w)), y1 = Math.min(this.h, Math.ceil(y + h));
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      let a = Math.min(1, i + 1 - x, x + w - i) * Math.min(1, j + 1 - y, y + h - j);   // (edge pixels partly covered)
      if (r) { const cx = Math.max(x + r - (i + 0.5), 0, i + 0.5 - (x + w - r)), cy = Math.max(y + r - (j + 0.5), 0, j + 0.5 - (y + h - r)); if (cx && cy) a *= Math.max(0, Math.min(1, r + 0.5 - Math.hypot(cx, cy))); }
      if (a > 0) this.blend((j * this.w + i) * 4, c, a);
    }
  }
  text(font, s, px, x, base, c) {
    if (!font) return x;
    for (const ch of s) { const g = font.glyph(ch.codePointAt(0), px), X = Math.round(x) + g.ox, Y = Math.round(base) + g.oy;
      if (g.a) for (let j = 0; j < g.h; j++) { const yy = Y + j; if (yy < 0 || yy >= this.h) continue;
        for (let i = 0; i < g.w; i++) { const a = g.a[j * g.w + i], xx = X + i; if (a && xx >= 0 && xx < this.w) this.blend((yy * this.w + xx) * 4, c, a / 255); } }
      x += g.adv; }
    return x;
  }
}

export class Overlays {
  constructor() { this.font = systemFont(); this.bold = systemFont("bold") ?? this.font; }
  get ok() { return !!this.font; }
  wid(s, px, b) { return (b ? this.bold : this.font)?.measure(s, px) ?? 0; }

  // the race board's markup -> { pic, w, h } (null: nothing to show); px: the 12 px of its stylesheet at this size
  board(html, px, maxH) {
    if (!this.font || !html) return null;
    const S = px / 12, lh = Math.round(px * 1.35), padX = 6 * S, tpx = px * 10 / 12, root = parseHTML(html), blocks = [];
    const runsOf = n => { const out = []; const walk = (k, cls) => { if (k.text !== undefined) { if (k.text) out.push({ text: k.text, cls }); return; } if (k.tag === "br") { out.push({ br: true }); return; }
      const c = k.tag === "span" ? k.cls : cls; for (const x of k.kids) walk(x, c); }; for (const k of n.kids) walk(k, []); return out; };
    const runW = (runs, size, bold) => runs.reduce((w, r) => w + (r.br ? 0 : r.cls.includes("tag") || r.cls.includes("yel") ? this.wid(r.text, tpx, false) + 6 * S + 4 * S : this.wid(r.text, size, bold)), 0);
    for (const n of root.kids) {
      if (n.tag === "div" && has(n, "hd")) { const [l, r] = n.kids.filter(k => k.tag === "span"); blocks.push({ t: "hd", title: l ? textOf(l) : "", lap: r ? runsOf(r) : [] }); }
      else if (n.tag === "div" && has(n, "tabs")) blocks.push({ t: "tabs", items: n.kids.filter(k => k.tag === "span").map(k => ({ text: textOf(k), on: has(k, "on") })) });
      else if (n.tag === "table") blocks.push({ t: "table", rows: n.kids.filter(k => k.tag === "tr").map(tr => ({ me: has(tr, "me"), sep: has(tr, "sep"), color: rgba(styleOf(tr, "color")),
        cells: tr.kids.filter(k => k.tag === "td").map(td => ({ cls: td.cls, span: td.colspan, runs: runsOf(td), align: styleOf(td, "text-align") })) })) });
      else if (n.tag === "div") { const lines = [[]]; for (const r of runsOf(n)) { if (r.br) lines.push([]); else lines.at(-1).push(r); }
        blocks.push({ t: "ft", lines, left: styleOf(n, "text-align") === "left", color: rgba(styleOf(n, "color")), px: styleOf(n, "font-size") ? parseFloat(styleOf(n, "font-size")) * S : tpx }); }
    }
    // widths: each table's columns from its cells (a cell over several columns counts for none)
    let W = 250 * S;
    for (const b of blocks) {
      if (b.t === "hd") W = Math.max(W, this.wid(b.title, px, true) + runW(b.lap, px, true) + 10 * S + 16 * S);
      else if (b.t === "tabs") W = Math.max(W, b.items.reduce((w, it) => w + this.wid(it.text, px) + 12 * S + 2 * S, 12 * S));
      else if (b.t === "ft") for (const l of b.lines) W = Math.max(W, runW(l, b.px) + 16 * S);
      else if (b.t === "table") { b.cols = []; for (const r of b.rows) { if (r.cells.length === 1 && r.cells[0].span > 1) continue; r.cells.forEach((c, i) => { b.cols[i] = Math.max(b.cols[i] ?? 0, runW(c.runs, px, c.cls.includes("num")) + 2 * padX); }); }
        W = Math.max(W, b.cols.reduce((a, v) => a + v, 0)); }
    }
    W = Math.ceil(W);
    let H = Math.round(6 * S); const rowsH = b => b.t === "hd" ? lh + 4 * S : b.t === "tabs" ? lh + 4 * S : b.t === "table" ? b.rows.reduce((h, r) => h + (r.sep && r.cells.length === 1 ? Math.round(lh * 0.67) : lh), 0) : b.lines.length * Math.round(b.px * 1.35) + 3 * S;
    for (const b of blocks) H += rowsH(b); H = Math.min(Math.ceil(H + 4 * S), Math.floor(maxH));
    const pic = new Pic(W, H), font = this.font, bold = this.bold, base = (y, h, size) => y + (h - (font.asc - font.desc) * size / font.upm) / 2 + font.asc * size / font.upm;
    pic.rect(0, 0, W, H, C.border, 6 * S); pic.rect(1, 1, W - 2, H - 2, C.bg, 6 * S - 1);
    // inline runs (text, tags) from x on a line box at y
    const inline = (runs, x, y, h, size, color, isBold) => {
      for (const r of runs) {
        if (r.cls.includes("tag") || r.cls.includes("yel")) {
          const tc = r.cls.includes("yel") ? C.yellow : r.cls.includes("fin") ? C.tagFin : r.cls.includes("led") ? C.tagLed : C.tag, fg = r.cls.includes("yel") || r.cls.includes("fin") ? C.dark : C.white;
          const yel = r.cls.includes("yel"), x0 = x + (yel ? 0 : 4 * S), tw = this.wid(r.text, tpx) + 6 * S, bh = Math.round(tpx * 1.3);
          pic.rect(x0, y + (h - bh) / 2, tw, bh, tc, 2 * S); pic.text(font, r.text, tpx, x0 + 3 * S, base(y, h, tpx), fg); x = x0 + tw + (yel ? 4 * S : 0);
        } else x = pic.text(isBold ? bold : font, r.text, size, x, base(y, h, size), color);
      }
      return x;
    };
    let y = Math.round(6 * S);
    for (const b of blocks) {
      if (y >= H) break;
      if (b.t === "hd") {
        pic.text(bold, b.title, px, 8 * S, base(y, lh, px), C.white);
        inline(b.lap, W - 8 * S - runW(b.lap, px, true), y, lh, px, C.yellow, true); y += lh + 4 * S;
      } else if (b.t === "tabs") {
        const n = b.items.length, gap = 2 * S, iw = (W - 12 * S - gap * (n - 1)) / n;
        b.items.forEach((it, i) => { const x = 6 * S + i * (iw + gap); if (it.on) pic.rect(x, y, iw, lh, C.tabOn, 3 * S);
          const tw = this.wid(it.text, px); pic.text(font, it.text, px, x + Math.max(2 * S, (iw - tw) / 2), base(y, lh, px), it.on ? C.white : C.dim); }); y += lh + 4 * S;
      } else if (b.t === "table") {
        const total = b.cols.reduce((a, v) => a + v, 0), stretch = b.rows.find(r => r.cells.length > 2)?.cells.findIndex(c => !c.cls.some(k => ["p", "num", "n", "g"].includes(k))) ?? -1;
        const cols = b.cols.map((v, i) => v + (i === (stretch >= 0 ? stretch : 2) ? W - total : 0));
        for (const r of b.rows) {
          if (r.sep && r.cells.length === 1) { const h = Math.round(lh * 0.67); const t = r.cells[0].runs.map(x => x.text ?? "").join(""), tw = this.wid(t, px); pic.text(font, t, px, (W - tw) / 2, base(y, h, px), C.sep); y += h; continue; }
          if (r.me) pic.rect(1, y, W - 2, lh, C.me);
          let x = 0;
          r.cells.forEach((c, i) => {
            const cw = cols[i] ?? 0, isNum = c.cls.includes("num"), right = c.align !== "left" && (c.cls.some(k => ["p", "num", "n", "g"].includes(k)) || (r.sep && c.align !== "left"));
            const color = r.color ?? (c.cls.includes("up") ? C.up : c.cls.includes("dn") ? C.dn : isNum ? C.yellow : c.cls.includes("p") ? C.dim : c.cls.includes("g") ? C.gap : r.me ? C.white : C.text);
            const w = runW(c.runs, px, isNum); inline(c.runs, right ? x + cw - padX - w : x + padX, y, lh, px, color, isNum); x += cw;
          });
          y += lh;
        }
      } else {
        const fh = Math.round(b.px * 1.35); y += 3 * S;
        for (const l of b.lines) { const w = runW(l, b.px); inline(l, b.left ? 8 * S : W - 8 * S - w, y, fh, b.px, b.color ?? C.ft, false); y += fh; }
      }
    }
    return { pic, w: W, h: H };
  }
  // one line of text on a dark band (the status line)
  line(text, px) {
    if (!this.font || !text) return null; const w = Math.ceil(this.wid(text, px) + px), h = Math.ceil(px * 1.6), pic = new Pic(w, h);
    pic.rect(0, 0, w, h, rgba("rgba(0,0,0,.6)"), px * 0.3); pic.text(this.font, text, px, px / 2, (h - (this.font.asc - this.font.desc) * px / this.font.upm) / 2 + this.font.asc * px / this.font.upm, rgba("#cfd3da"));
    return { pic, w, h };
  }
}

// ---- drawing them: a texture per overlay, a quad each, over whatever the page drew (the page's own GL state is
// put back by its stateReset afterwards)
export function overlayDrawer(gl) {
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, "#version 300 es\nlayout(location=0) in vec2 a; uniform vec4 r; out vec2 uv; void main(){ uv = a; gl_Position = vec4(r.x + a.x * r.z, r.y - a.y * r.w, 0.0, 1.0); }"));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "#version 300 es\nprecision mediump float; uniform sampler2D t; in vec2 uv; out vec4 o; void main(){ o = texture(t, uv); }"));
  gl.bindAttribLocation?.(p, 0, "a"); gl.linkProgram(p);
  const ur = gl.getUniformLocation(p, "r"), ut = gl.getUniformLocation(p, "t");
  const vao = gl.createVertexArray(), vb = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  const tex = new Map();
  return {
    // slot: a name; o: { pic, w, h } or null; uploaded only when `fresh`
    set(slot, o) { let t = tex.get(slot); if (!o) { if (t) { gl.deleteTexture(t.t); tex.delete(slot); } return; }
      if (!t) { t = { t: gl.createTexture() }; tex.set(slot, t); }
      gl.bindTexture(gl.TEXTURE_2D, t.t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, o.w, o.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, o.pic.px);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      t.w = o.w; t.h = o.h; },
    has: slot => tex.has(slot),
    // draw the slots at their places (pixels from the top-left of the W x H window)
    draw(list, W, H) {
      if (!list.length) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      for (const c of [gl.DEPTH_TEST, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.CULL_FACE]) gl.disable(c);
      gl.colorMask(true, true, true, true); gl.enable(gl.BLEND); gl.blendEquation?.(gl.FUNC_ADD); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.useProgram(p); gl.bindVertexArray(vao); gl.activeTexture(gl.TEXTURE0); gl.bindSampler?.(0, null); gl.uniform1i(ut, 0);
      for (const [slot, x, y] of list) { const t = tex.get(slot); if (!t) continue; gl.bindTexture(gl.TEXTURE_2D, t.t);
        gl.uniform4f(ur, (Math.round(x) / W) * 2 - 1, 1 - (Math.round(y) / H) * 2, (t.w / W) * 2, (t.h / H) * 2); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.disable(gl.BLEND); gl.bindVertexArray(null);
    },
    size: slot => { const t = tex.get(slot); return t ? [t.w, t.h] : [0, 0]; },
  };
}
