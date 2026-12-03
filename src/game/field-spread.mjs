// field-spread.mjs — how far apart the AI field races, per track (launcher: Tracks tab, "Field spread";
// roster/field-spread.json { default: 100, tracks: { "<TRID>": percent } }).
//
// Each car record (0x5C0 bytes from 0x2951E0, slot 0 = player 1) gets five rating-derived numbers when a session
// starts: +0x1D4, +0x1DC, +0x1E0, +0x1E4, +0x1E8 (floats about 0.6-1.0, from DRVR / DSKL: equal for every car when
// the ratings are). Squeezing or stretching them around the AI field's mean changes how much faster the good drivers
// are than the rest while the field's average pace stays: tests at Michigan and Bristol (150 s of green, gap from
// the leader to 20th): 0% 0.037 / 0.10 laps, 100% (the game) 0.056 / 0.33, 300% 0.115 / 0.41. Drafting, the start
// and wrecks keep some spread at 0%. Applied each time the game sets the numbers (practice, qualifying, the race),
// and again when the setting changes; the players' cars are left alone.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const REC = 0x2951e0, SIZE = 0x5c0, OFFS = [0x1d4, 0x1dc, 0x1e0, 0x1e4, 0x1e8];

export function readSpread(file) { try { const j = JSON.parse(readFileSync(file, "utf8")); return { default: Number.isFinite(+j.default) ? +j.default : 100, tracks: j.tracks ?? {} }; } catch { return { default: 100, tracks: {} }; } }

export function createFieldSpread(g, rosterDir) {
  const file = rosterDir ? join(rosterDir, "field-spread.json") : null, m = g.mem;
  let cfg = { default: 100, tracks: {} }, cfgAt = -1, checked = 0, frame = 0;
  let base = null, written = null, rtKey = null, lastS = 1;
  const rf = a => m.rf(a), wf = (a, v) => m.w32(a, new Uint32Array(new Float32Array([v]).buffer)[0]), same = (a, b) => Math.abs(a - b) < 1e-6;
  const settings = () => { if (!file) return cfg; const now = Date.now(); if (now - checked > 2000) { checked = now; let t = -1; try { t = statSync(file).mtimeMs; } catch {} if (t !== cfgAt) { cfgAt = t; cfg = t < 0 ? { default: 100, tracks: {} } : readSpread(file); } } return cfg; };
  return {
    tick() {
      if (++frame % 20) return;
      try {
        const rt = m.r32(0x2f32d8); if (!rt) { base = written = null; rtKey = null; return; }
        const N = m.r8(0x28a553); if (!(N >= 2 && N <= 43)) return;
        const T = n => g.db?.tables.get(n)?.rows ?? [], trid = T("GINF")[0]?.TRID, c = settings();
        const p0 = +(c.tracks?.[String(trid)] ?? c.default ?? 100), s = Math.max(0, Math.min(4, (Number.isFinite(p0) ? p0 : 100) / 100));
        const humans = Math.max(1, T("CARS").filter(x => x.PLID >= 0).length), first = Math.min(humans, N - 1);
        const key = `${rt}:${N}`; if (key !== rtKey) { rtKey = key; base = written = null; }
        if (!base && s === 1) return;
        const cur = []; for (let k = first; k < N; k++) cur.push(OFFS.map(o => rf(REC + k * SIZE + o)));
        if (cur.some(v => v.some(x => !(x > 0.01 && x < 3)))) return;   // (not set yet)
        // the game (re)set some: those become the base again
        let changed = !base || s !== lastS;
        if (!base) { base = cur.map(v => v.slice()); written = cur.map(v => v.slice()); }
        cur.forEach((v, i) => v.forEach((x, j) => { if (!same(x, written[i][j])) { base[i][j] = x; changed = true; } }));
        if (!changed) return;
        lastS = s;
        for (let j = 0; j < OFFS.length; j++) {
          const mean = base.reduce((a, v) => a + v[j], 0) / base.length;
          base.forEach((v, i) => { const x = Math.max(0.05, Math.min(1.6, mean + s * (v[j] - mean))); wf(REC + (first + i) * SIZE + OFFS[j], x); written[i][j] = rf(REC + (first + i) * SIZE + OFFS[j]); });
        }
      } catch {}
    },
  };
}
