// stall-prof.mjs — what the game was doing in a long step: V8's sampling profiler runs all along (1 ms samples, the
// profile restarted every 20 s to keep it small); after a step over the threshold the profile is taken, the samples of
// that step summed by function and the heaviest (own time, and time inside, our code only, without the frames every sample passes through) written to logs/stalls.log.
// Off by default: NT04_STALL_PROF=1 turns it on. (It cost a pause of its own: restarting the profile every 20 s held
// the game's thread for 60-100 ms on a player's machine, a visible hitch every 20-25 s of racing, 2026-12-03.)
import { Session } from "node:inspector";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function stallProfiler(logFile) {
  if (process.env.NT04_STALL_PROF !== "1") return null;
  const s = new Session(); try { s.connect(); } catch { return null; }
  const post = (m, p = {}) => new Promise((ok, bad) => s.post(m, p, (e, r) => e ? bad(e) : ok(r)));
  let busy = false, since = performance.now();
  const start = () => post("Profiler.start").catch(() => {});
  post("Profiler.enable").then(() => post("Profiler.setSamplingInterval", { interval: 1000 })).then(start).catch(() => {});
  const restart = () => { if (busy) return; busy = true; post("Profiler.stop").catch(() => {}).then(start).finally(() => { busy = false; since = performance.now(); }); };
  setInterval(() => { if (performance.now() - since > 20000) restart(); }, 5000).unref();
  return {
    // a step of `ms` just ended: sum its samples (the profile's last `ms`)
    stall(ms, label) {
      if (busy) return; busy = true;
      post("Profiler.stop").then(({ profile: p }) => {
        const nodes = new Map(), parent = new Map(); for (const n of p.nodes) { nodes.set(n.id, n); for (const c of n.children ?? []) parent.set(c, n.id); }
        let t = p.startTime; const from = p.endTime - ms * 1000, self = new Map(), incl = new Map();
        const name = n => { const f = n.callFrame, u = f.url.split(/[\\/]/).pop(); return `${f.functionName || "(anon)"}${u ? ` ${u}:${f.lineNumber + 1}` : ""}`; };
        p.samples.forEach((id, i) => {
          t += p.timeDeltas[i]; if (t < from) return; const d = (p.timeDeltas[i + 1] ?? 1000) / 1000;
          const n = nodes.get(id), k = name(n); self.set(k, (self.get(k) ?? 0) + d);
          const seen = new Set(); for (let q = id; q !== undefined; q = parent.get(q)) { const m = nodes.get(q), u = m.callFrame.url;
            if (m.callFrame.functionName === "(root)" || !/[\\/]src[\\/]|recomp/.test(u) && !/^\(/.test(m.callFrame.functionName)) continue; const kk = name(m); if (seen.has(kk)) continue; seen.add(kk); incl.set(kk, (incl.get(kk) ?? 0) + d); }
        });
        const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0)} ms ${k}`).join("; ");
        const line = `${new Date().toISOString()} step ${ms.toFixed(0)} ms${label ? ` (${label})` : ""}\n  own: ${top(self, 10)}\n  inside: ${top(new Map([...incl].filter(([, v]) => v < 0.9 * ms)), 16)}\n`;
        try { mkdirSync(dirname(logFile), { recursive: true }); appendFileSync(logFile, line); } catch {}
      }).catch(() => {}).then(start).finally(() => { busy = false; since = performance.now(); });
    },
  };
}
