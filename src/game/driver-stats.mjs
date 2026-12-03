// driver-stats.mjs — every driver's ratings and stats as the game's database has them now (the Drivers page: the
// game page's /drivers, the launcher's Drivers button). Read only.
//   DRVR: DSPD speed, DCTL car control, DDEF defense, DAGR aggression, DDUR durability (the game never changes them;
//         silly-season.mjs "progression" does), BYER birth year, RKYR rookie year, DSTT 1 retired.
//   DSKL: track skill per TRCK.TTYP (0 short, 1 speedway, 2 superspeedway, 3 road and flat tracks).
//   DRST: one row per driver and season (1953-2002 from nascar.db, then the seasons played): RSTR starts, NWIN wins,
//         TOP5, TP10, NPOL poles, CPNT points, CRNK points position, CWIN champion, EARN, TFPS / TSPS sums of finish /
//         start positions, NLLD laps led (0 in the game's history rows).
//   CARS: the driver's car (CCRC 1 running; CTYP 1 / 2 Cup, 3 Busch, 4 fill-in pool, 0 legends; PLID >= 0 a player).
//   SSCT / SSTP: the silly season's contracts and team prestige (when "Team prestige and contracts" is on).
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const DRIVERS_FILE = "drivers.json";
const RATINGS = ["DSPD", "DCTL", "DDEF", "DAGR", "DDUR"];
const MODES = { 1: "Season", 2: "Career" };

export function driverStats(db) {
  const T = n => db.tables.get(n)?.rows ?? [], str = v => String(v ?? "").trim();
  const ginf = T("GINF")[0] ?? {}, year = ginf.YEAR ?? 0, mode = MODES[ginf.GMOD] ?? "Quick race";
  const teams = new Map(T("TEAM").map(t => [t.TMID, str(t.TMNM)]));
  const pres = new Map(T("SSTP").map(r => [r.TMID, r.PRES])), cont = new Map(T("SSCT").map(r => [r.DRID, r]));
  // the car a driver drives: a running one first (Cup, Busch, pool), else any car of his
  const rank = c => (c.CCRC === 1 ? 0 : 10) + ({ 1: 0, 2: 0, 3: 1, 4: 2, 0: 3 }[c.CTYP] ?? 4);
  const car = new Map();
  for (const c of T("CARS")) if (c.DRID >= 0 && c.CTYP !== 7 && (!car.has(c.DRID) || rank(c) < rank(car.get(c.DRID)))) car.set(c.DRID, c);
  const players = new Set(T("CARS").filter(c => c.PLID >= 0).map(c => c.DRID));
  const skills = new Map(); for (const s of T("DSKL")) { const a = skills.get(s.DRID) ?? {}; a[s.TTYP] = s.DSKL; skills.set(s.DRID, a); }
  const stats = new Map(); for (const r of T("DRST")) { const a = stats.get(r.DRID) ?? []; a.push(r); stats.set(r.DRID, a); }
  const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] | 0), 0);
  const line = rows => { const st = sum(rows, "RSTR");
    return { starts: st, wins: sum(rows, "NWIN"), top5: sum(rows, "TOP5"), top10: sum(rows, "TP10"), poles: sum(rows, "NPOL"), earnings: sum(rows, "EARN"),
      avgFinish: st ? Math.round(sum(rows, "TFPS") / st * 10) / 10 : null, avgStart: st ? Math.round(sum(rows, "TSPS") / st * 10) / 10 : null }; };
  const drivers = [];
  for (const d of T("DRVR")) {
    if (d.DRID < 0 || /customcar/i.test(str(d.LNAM))) continue;
    const c = car.get(d.DRID), own = stats.get(d.DRID) ?? [], cur = own.filter(r => r.YEAR === year), k = cont.get(d.DRID);
    const status = d.DSTT === 1 ? "Retired" : !c || c.CCRC !== 1 ? "No ride" : [1, 2].includes(c.CTYP) ? "Cup" : c.CTYP === 3 ? "Busch" : c.CTYP === 4 ? "Fill-in" : c.CTYP === 0 ? "Legend" : "Other";
    const ride = c && c.CCRC === 1 && d.DSTT !== 1;
    const r = Object.fromEntries(RATINGS.map(x => [x, d[x] | 0]));
    drivers.push({
      drid: d.DRID, name: `${str(d.FNAM)} ${str(d.LNAM)}`.trim(), player: players.has(d.DRID), status,
      car: ride ? str(c.CNMD ?? c.CNUM) : "", team: ride ? teams.get(c.TMID) ?? "" : "", prestige: ride ? pres.get(c.TMID) ?? null : null,
      age: d.BYER > 1900 ? year - d.BYER : null, rookieYear: d.RKYR > 1900 ? d.RKYR : null, hometown: [str(d.CITY), str(d.STAT)].filter(Boolean).join(", "),
      retiredYear: d.DSTT === 1 && d.RETY > 1900 ? d.RETY : null,
      ratings: r, overall: Math.round(RATINGS.reduce((a, x) => a + r[x], 0) / 5 * 10) / 10, skills: skills.get(d.DRID) ?? {},
      season: cur.length ? { ...line(cur), points: sum(cur, "CPNT"), rank: cur[0].CRNK || null, champion: cur.some(x => x.CWIN) } : null,
      career: own.length ? { ...line(own), seasons: new Set(own.filter(x => x.RSTR > 0).map(x => x.YEAR)).size, titles: own.filter(x => x.CWIN).length,
        years: own.length ? [Math.min(...own.map(x => x.YEAR)), Math.max(...own.map(x => x.YEAR))] : null } : null,
      contract: k ? (k.TMID === 255 ? { freeAgent: true } : { team: teams.get(k.TMID) ?? "", through: k.YEND }) : null,
    });
  }
  const pl = drivers.find(x => x.player);
  return { mode, year, player: pl?.name ?? null, time: new Date().toISOString(), contracts: T("SSCT").length > 0, drivers };
}

// the snapshot the launcher shows while the game is not running (written when a season / career is loaded or saved)
export function saveDriverStats(dir, db) {
  try { const s = driverStats(db); if (s.mode === "Quick race") return false; mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, DRIVERS_FILE), JSON.stringify(s)); return true; } catch { return false; }
}
