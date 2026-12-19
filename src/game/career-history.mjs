// career-history.mjs — a career's season history: every race's results and summary, kept after the season ends.
// The game keeps one season of race results: DRRS (one row per car and race: RORD, RAID, DRID, SPOS start, EPOS
// finish, NLAP laps, NLLD laps led, CPNT + BONU points, EARN, FLAP fastest lap seconds, TSPD speed) and RSTT (per race:
// NLCH lead changes, RSCL cautions, RCLP caution laps, RWIN, CPTS / DPTS / FPTS / PPTS make points), and deletes them
// when the next season starts ("delete from RSTT", then "delete from DRRS"; gamecode calls onResultsReset before each). DRST (driver season
// totals: points, CRNK, wins, top 5 / 10, poles, starts, CWIN) is kept for every year by the game itself.
// Kept here, in tables of our own saved with the career (STAB UFIL 2, like silly-season.mjs's):
//   (DRRS SPOS / EPOS count from 0: 0 = pole / winner)
//   SHRR  race results     YEAR, RORD, RAID, DRID, SPOS, EPOS, NLAP, NLLD, CPNT (with bonus), EARN, FLAP, TMID, CNUM
//   SHRS  race summaries   YEAR, RORD, RAID, NLCH, RSCL, RCLP, CPTS, DPTS, FPTS, PPTS
//   SHSD  season rides     YEAR, DRID, TMID, CNUM, CTYP (the team and number each driver ended the season with:
//                          noteRides, as the last race is done and before the off-season, 0xB0260, retires drivers
//                          and moves them; the results were archived only later, when retirees no longer had a car)
// historyData(db) puts the kept seasons, the season being played (live tables) and the game's DRST totals together
// for the Seasons page (game page /history, launcher Career stats tab).
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const HISTORY_FILE = "history.json";
const CAREER_START = 2003;
const SCHEMA = {
  SHRR: [["YEAR", 3, 16], ["RORD", 3, 8], ["RAID", 3, 16], ["DRID", 2, 32], ["SPOS", 3, 8], ["EPOS", 3, 8], ["NLAP", 3, 16], ["NLLD", 3, 16], ["CPNT", 3, 16], ["EARN", 2, 32], ["FLAP", 4, 32], ["TMID", 3, 8], ["CNUM", 3, 16]],
  SHRS: [["YEAR", 3, 16], ["RORD", 3, 8], ["RAID", 3, 16], ["NLCH", 3, 16], ["RSCL", 3, 16], ["RCLP", 3, 16], ["CPTS", 3, 16], ["DPTS", 3, 16], ["FPTS", 3, 16], ["PPTS", 3, 16]],
  SHSD: [["YEAR", 3, 16], ["DRID", 2, 32], ["TMID", 3, 8], ["CNUM", 3, 16], ["CTYP", 3, 8]],
};
export function ensureHistoryTables(db) {
  for (const [name, fs] of Object.entries(SCHEMA)) {
    if (db.tables.has(name)) continue;
    let off = 0; const fields = fs.map(([n, type, bits]) => { const f = { name: n, type, offset: off, bits }; off += bits; return f; });
    db.tables.set(name, { name, flags: 4, recSize: off >> 3, capacity: 256, indexCount: 0, fields, rows: [] });
  }
  const stab = db.tables.get("STAB");
  if (stab) for (const name of Object.keys(SCHEMA)) if (!stab.rows.some(r => r.TNAM === name && r.UFIL === 2)) { if (stab.rows.length >= stab.capacity) stab.capacity = stab.rows.length + 4; stab.rows.push({ ICRC: 1, UFIL: 2, TNAM: name }); }
}
// a new career, or a loaded save without them (keep: the tables the save brought)
export function resetHistoryTables(db, keep = null) { for (const n of Object.keys(SCHEMA)) { if (keep?.has?.(n)) continue; const t = db.tables.get(n); if (t) t.rows = []; } }

const T = (db, n) => db.tables.get(n)?.rows ?? [];
// the season the live DRRS rows belong to: GINF.YEAR, or the year before when that one has no races yet in DRST
function liveYear(db) {
  const y = T(db, "GINF")[0]?.YEAR ?? 0, st = T(db, "DRST");
  return st.some(r => r.YEAR === y && r.RSTR > 0) || !st.some(r => r.YEAR === y - 1 && r.RSTR > 0) ? y : y - 1;
}
// each driver's car now: his active one (a player's own car first)
function ridesNow(db) {
  const cars = T(db, "CARS"), byDr = new Map(); for (const c of cars) if (c.DRID >= 0 && c.CCRC === 1 && c.CTYP !== 7 && !byDr.has(c.DRID)) byDr.set(c.DRID, c);
  for (const c of cars) if (c.DRID >= 0 && c.PLID >= 0) byDr.set(c.DRID, c);
  return byDr;
}
// the rides the season ended with (gamecode, before the off-season routine 0xB0260)
export function noteRides(db) {
  const g = T(db, "GINF")[0]; if (g?.GMOD !== 2) return 0;
  const year = liveYear(db); if (!T(db, "DRST").some(r => r.YEAR === year && r.RSTR > 0)) return 0;
  ensureHistoryTables(db);
  const byDr = ridesNow(db), D = db.tables.get("SHSD"); D.rows = D.rows.filter(r => r.YEAR !== year);
  for (const r of T(db, "DRST")) if (r.YEAR === year) { const c = byDr.get(r.DRID); if (c) D.rows.push({ YEAR: year, DRID: r.DRID, TMID: c.TMID, CNUM: c.CNUM, CTYP: c.CTYP }); }
  if (D.rows.length > D.capacity) D.capacity = Math.min(0xffff, D.rows.length + 512);
  db.invalidate?.();
  return D.rows.length;
}
// keep the season being played (before the game deletes it); only in a career, only races that ran
export function archiveSeason(db) {
  const g = T(db, "GINF")[0]; if (g?.GMOD !== 2) return 0;
  const rr = T(db, "DRRS"), rs = T(db, "RSTT"); if (!rr.length && !rs.length) return 0;   // (called for both deletes: RSTT goes first)
  const year = liveYear(db);
  if (!T(db, "DRST").some(r => r.YEAR === year && r.RSTR > 0)) return 0;   // (results that are not this career's)
  ensureHistoryTables(db);
  const R = db.tables.get("SHRR"), S = db.tables.get("SHRS"), D = db.tables.get("SHSD");
  // (the rides noted as the season ended, when there are: by now the off-season has changed the cars)
  const kept = D.rows.filter(r => r.YEAR === year), byDr = kept.length ? new Map(kept.map(r => [r.DRID, r])) : ridesNow(db);
  if (rr.length) { R.rows = R.rows.filter(r => r.YEAR !== year); if (!kept.length) D.rows = D.rows.filter(r => r.YEAR !== year); }
  if (rs.length) S.rows = S.rows.filter(r => r.YEAR !== year);
  for (const r of rr) { const c = byDr.get(r.DRID);
    R.rows.push({ YEAR: year, RORD: r.RORD, RAID: r.RAID, DRID: r.DRID, SPOS: r.SPOS, EPOS: r.EPOS, NLAP: r.NLAP, NLLD: r.NLLD, CPNT: (r.CPNT | 0) + (r.BONU | 0), EARN: r.EARN, FLAP: r.FLAP, TMID: c?.TMID ?? 255, CNUM: c?.CNUM ?? 0 }); }
  for (const r of rs) S.rows.push({ YEAR: year, RORD: r.RORD, RAID: r.RAID, NLCH: r.NLCH, RSCL: Math.max(0, r.RSCL), RCLP: Math.max(0, r.RCLP), CPTS: r.CPTS, DPTS: r.DPTS, FPTS: r.FPTS, PPTS: r.PPTS });
  if (rr.length && !kept.length) for (const r of T(db, "DRST")) if (r.YEAR === year) { const c = byDr.get(r.DRID); if (c) D.rows.push({ YEAR: year, DRID: r.DRID, TMID: c.TMID, CNUM: c.CNUM, CTYP: c.CTYP }); }
  for (const t of [R, S, D]) if (t.rows.length > t.capacity) t.capacity = Math.min(0xffff, t.rows.length + 512);
  db.invalidate?.();
  return rr.length + rs.length;
}

const clean = s => String(s ?? "").replace(/[±°]/g, "").trim();
// RACE.ASTY: 1 All-Star, 2 Shootout, 4 All-Star Open (no points); 3 is the Daytona 500
const EXHIBITION = new Set([1, 2, 4]);
const MAKES = [["CPTS", "Chevrolet"], ["DPTS", "Dodge"], ["FPTS", "Ford"], ["PPTS", "Pontiac"]];
export function historyData(db) {
  const g = T(db, "GINF")[0] ?? {}, mode = { 1: "Season", 2: "Career" }[g.GMOD] ?? "Quick race";
  const drv = new Map(T(db, "DRVR").map(d => [d.DRID, `${clean(d.FNAM)} ${clean(d.LNAM)}`.trim()]));
  const teams = new Map(T(db, "TEAM").map(t => [t.TMID, clean(t.TMNM)]));
  const races = new Map(T(db, "RACE").map(r => [r.RAID, r])), tracks = new Map(T(db, "TRCK").map(t => [t.TRID, clean(t.TRNM)]));
  const player = new Set(T(db, "CARS").filter(c => c.PLID >= 0).map(c => c.DRID));
  if (mode === "Quick race") return { mode, year: g.YEAR ?? 0, player: null, time: new Date().toISOString(), seasons: [] };
  // the season being played is GINF.YEAR (archiveSeason's liveYear is for the moment the game deletes the results,
  // when GINF may already be the next year)
  const live = g.YEAR ?? 0, cars = T(db, "CARS"), now = new Map(); for (const c of cars) if (c.DRID >= 0 && c.CCRC === 1 && c.CTYP !== 7 && !now.has(c.DRID)) now.set(c.DRID, c);
  for (const c of cars) if (c.DRID >= 0 && c.PLID >= 0) now.set(c.DRID, c);
  // a retired driver's parked car (his team folded with him): his team for seasons kept before rides were noted at
  // the season's end (noteRides), which have no ride for him
  const parked = new Map(); for (const c of cars) if (c.DRID >= 0 && c.CTYP !== 7 && c.CCRC !== 1 && (!parked.has(c.DRID) || [1, 2].includes(c.CTYP))) parked.set(c.DRID, c);
  // results by year: kept seasons + the live one
  const res = new Map(), sum = new Map(), rides = new Map();
  const put = (m, y, r) => { const a = m.get(y) ?? []; a.push(r); m.set(y, a); };
  // (the season being played: the game's live tables; kept rows for it only while the game is between seasons and
  // has already deleted them)
  const liveR = (g.GMOD === 2 || g.GMOD === 1) ? T(db, "DRRS") : [], liveS = (g.GMOD === 2 || g.GMOD === 1) ? T(db, "RSTT") : [];
  for (const r of T(db, "SHRR")) if (r.YEAR !== live || !liveR.length) put(res, r.YEAR, r);
  for (const r of T(db, "SHRS")) if (r.YEAR !== live || !liveS.length) put(sum, r.YEAR, r);
  for (const r of T(db, "SHSD")) put(rides, r.YEAR, r);   // (the live year's: noted at its end, before the off-season)
  const liveRide = new Map((rides.get(live) ?? []).map(r => [r.DRID, r]));
  for (const r of liveR) { const c = liveRide.get(r.DRID) ?? now.get(r.DRID); put(res, live, { ...r, CPNT: (r.CPNT | 0) + (r.BONU | 0), TMID: c?.TMID ?? 255, CNUM: c?.CNUM ?? 0 }); }
  for (const r of liveS) put(sum, live, r);
  // the years: every DRST year this career has races in (a career starts at the year it was made; older DRST rows
  // are the game's real history), with GINF.YEAR as the season being played
  // (a new career starts in 2003, GINF.YEAR of nascar.db; DRST rows before that are the game's real 1953-2002 seasons)
  const first = Math.min(...res.keys(), live, CAREER_START), years = new Set([live, ...res.keys()]);
  for (const r of T(db, "DRST")) if (r.YEAR >= first && r.RSTR > 0) years.add(r.YEAR);
  const sched = T(db, "SCHD").filter(r => r.SCID === g.SCID).sort((a, b) => a.RORD - b.RORD);
  const seasons = [...years].sort((a, b) => b - a).map(year => {
    const rows = res.get(year) ?? [], sm = new Map((sum.get(year) ?? []).map(r => [r.RORD, r]));
    const rideOf = new Map((rides.get(year) ?? []).map(r => [r.DRID, r]));
    const who = (id, r) => { const t = r && teams.has(r.TMID) ? r : rideOf.get(id) ?? (year === live ? now.get(id) : null) ?? parked.get(id) ?? r;
      return { drid: id, name: drv.get(id) ?? `driver ${id}`, player: player.has(id), car: t?.CNUM ? String(t.CNUM) : "", team: teams.get(t?.TMID) ?? "" }; };
    const byRace = new Map(); for (const r of rows) { const a = byRace.get(r.RORD) ?? []; a.push(r); byRace.set(r.RORD, a); }
    const raceList = [...byRace.entries()].sort((a, b) => a[0] - b[0]).map(([rord, rs]) => {
      rs.sort((a, b) => a.EPOS - b.EPOS);
      const raid = rs[0].RAID, race = races.get(raid), win = rs[0], laps = Math.max(...rs.map(r => r.NLAP)), s = sm.get(rord);
      const pole = rs.find(r => r.SPOS === 0), led = rs.reduce((a, r) => (r.NLLD > (a?.NLLD ?? 0) ? r : a), null);
      const fast = rs.filter(r => r.FLAP > 0).reduce((a, r) => (!a || r.FLAP < a.FLAP ? r : a), null);
      return { rord, raid, name: clean(race?.RNAM) || `race ${raid}`, track: tracks.get(race?.TRID) ?? "", exhibition: EXHIBITION.has(race?.ASTY), laps,
        winner: who(win.DRID, win), pole: pole ? who(pole.DRID, pole) : null, mostLed: led ? { ...who(led.DRID, led), laps: led.NLLD } : null,
        fastest: fast ? { ...who(fast.DRID, fast), time: Math.round(fast.FLAP * 1000) / 1000 } : null,
        leadChanges: s?.NLCH ?? null, cautions: s ? Math.max(0, s.RSCL) : null, cautionLaps: s ? Math.max(0, s.RCLP) : null,
        makes: s ? MAKES.map(([k, n]) => ({ make: n, points: s[k] | 0 })).sort((a, b) => b.points - a.points) : null,
        results: rs.map(r => ({ ...who(r.DRID, r), pos: r.EPOS + 1, start: r.SPOS + 1, laps: r.NLAP, down: laps - r.NLAP, led: r.NLLD, points: r.CPNT | 0, earnings: r.EARN | 0, fastLap: r.FLAP > 0 ? Math.round(r.FLAP * 1000) / 1000 : null })) };
    });
    // the races still to come (the season being played)
    const done = new Set(raceList.map(r => r.rord));
    const upcoming = year === live && (g.GMOD === 2 || g.GMOD === 1) ? sched.filter(s => !done.has(s.RORD) && s.RORD >= (g.RORD ?? 0)).map(s => { const r = races.get(s.RAID); return { rord: s.RORD, raid: s.RAID, name: clean(r?.RNAM), track: tracks.get(r?.TRID) ?? "", exhibition: EXHIBITION.has(r?.ASTY) }; }) : [];
    // standings: the game's DRST totals for the year
    const st = T(db, "DRST").filter(r => r.YEAR === year && (r.RSTR > 0 || r.CPNT > 0));
    const standings = st.map(r => { const ride = rideOf.get(r.DRID) ?? (year === live ? now.get(r.DRID) : null) ?? parked.get(r.DRID);
      return { ...who(r.DRID, ride), rank: r.CRNK || null, points: r.CPNT | 0, starts: r.RSTR, wins: r.NWIN, top5: r.TOP5, top10: r.TP10, poles: r.NPOL, lapsLed: r.NLLD | 0,
        avgFinish: r.RSTR ? Math.round(r.TFPS / r.RSTR * 10) / 10 : null, avgStart: r.RSTR ? Math.round(r.TSPS / r.RSTR * 10) / 10 : null, earnings: r.EARN | 0, champion: !!r.CWIN,
        series: ride ? (ride.CTYP === 3 ? "Busch" : [1, 2].includes(ride.CTYP) ? "Cup" : "") : "" }; })
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || b.points - a.points);
    const champ = standings.find(s => s.champion) ?? null;
    return { year, current: year === live, champion: champ, races: raceList, upcoming, standings, hasResults: rows.length > 0 };
  });
  const pl = [...player][0];
  return { mode, year: live, player: pl !== undefined ? drv.get(pl) ?? null : null, time: new Date().toISOString(), seasons };
}
export function saveHistory(dir, db) {
  try { const h = historyData(db); if (h.mode !== "Career") return false; mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, HISTORY_FILE), JSON.stringify(h)); return true; } catch { return false; }
}
