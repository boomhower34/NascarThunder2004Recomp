import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ACHIEVEMENTS = [
  { id: "career", title: "Career Beginnings", description: "Reach the career hub." },
  { id: "qualifying", title: "On the Clock", description: "Complete a timed qualifying lap." },
  { id: "race_win", title: "Victory Lane", description: "Win a race." },
  { id: "top3", title: "Podium Finish", description: "Finish in the top 3." },
  { id: "top5", title: "Top Five", description: "Finish in the top 5." },
  { id: "career_champion", title: "Career Champion", description: "Win a career championship." },
  { id: "career_3_championships", title: "Three-Time Champion", description: "Win 3 career championships." },
  { id: "career_5_championships", title: "Five-Time Champion", description: "Win 5 career championships." },
  { id: "lap_leader", title: "Lap Leader", description: "Lead at least one lap in a race." },
  { id: "five_laps_led", title: "In Command", description: "Lead five laps in a race." },
  { id: "race_finish", title: "Checkered Flag", description: "Finish a race." },
  { id: "top_ten", title: "Top Ten", description: "Finish in the top 10 of a points race." },
];

export function readAchievements(saveDir) {
  let data;
  try { data = JSON.parse(readFileSync(join(saveDir, "achievements.json"), "utf8")); }
  catch (e) { if (e.code === "ENOENT") return {}; throw e; }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid achievements file");
  return data;
}

export function achievementList(saveDir) {
  const earned = readAchievements(saveDir);
  return ACHIEVEMENTS.map(a => ({ ...a, unlockedAt: earned[a.id] ?? null }));
}

export function resetAchievements(saveDir) {
  try { unlinkSync(join(saveDir, "achievements.json")); return true; }
  catch (e) { if (e.code === "ENOENT") return false; throw e; }
}

export function createAchievements(saveDir) {
  const earned = readAchievements(saveDir);
  return {
    award(id) {
      const achievement = ACHIEVEMENTS.find(a => a.id === id);
      if (!achievement) throw new Error(`unknown achievement: ${id}`);
      if (earned[id]) return null;
      const next = { ...earned, [id]: new Date().toISOString() };
      mkdirSync(saveDir, { recursive: true });
      const path = join(saveDir, "achievements.json"), temp = `${path}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(next, null, 2));
      renameSync(temp, path);
      Object.assign(earned, next);
      return achievement;
    },
  };
}

export function observeAchievements(achievements, { screens = [], race = null, db = null } = {}) {
  const unlocked = [];
  if (screens.some(s => s.group === 9 && s.screen === 0)) unlocked.push("career");
  if (race?.active && race.timed && race.session === "Qualifying" &&
      race.board?.some(row => row.player && row.laps > 0 && row.best > 0)) unlocked.push("qualifying");
  if (race?.active && !race.timed) {
    const player = race.board?.find(row => row.player);
    if (player?.led >= 1) unlocked.push("lap_leader");
    if (player?.led >= 5) unlocked.push("five_laps_led");
  }
  if (race?.over && Array.isArray(race.board)) {
    const player = race.board.find(row => row.player);
    if (player) {
      if (player.pos === 1) unlocked.push("race_win");
      if (player.pos <= 3) unlocked.push("top3");
      if (player.pos <= 5) unlocked.push("top5");
      if (player.fin) unlocked.push("race_finish");
      if (player.fin && race.scoring && player.pos <= 10) unlocked.push("top_ten");
    }
  }
  const ginf = db?.tables?.get("GINF")?.rows?.[0];
  if (ginf?.GMOD === 2) {
    const playerIds = new Set((db.tables.get("CARS")?.rows ?? []).filter(row => row.PLID >= 0).map(row => row.DRID));
    const titles = (db.tables.get("DRST")?.rows ?? []).filter(row => row.CWIN && playerIds.has(row.DRID)).length;
    if (titles >= 1) unlocked.push("career_champion");
    if (titles >= 3) unlocked.push("career_3_championships");
    if (titles >= 5) unlocked.push("career_5_championships");
  }
  return unlocked.map(id => achievements.award(id)).filter(Boolean);
}
