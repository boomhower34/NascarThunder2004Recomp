import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ACHIEVEMENTS = [
  { id: "career", title: "Career Beginnings", description: "Reach the career hub." },
  { id: "qualifying", title: "On the Clock", description: "Complete a timed qualifying lap." },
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

export function observeAchievements(achievements, { screens = [], race = null } = {}) {
  const unlocked = [];
  if (screens.some(s => s.group === 9 && s.screen === 0)) unlocked.push("career");
  if (race?.active && race.timed && race.session === "Qualifying" &&
      race.board?.some(row => row.player && row.laps > 0 && row.best > 0)) unlocked.push("qualifying");
  return unlocked.map(id => achievements.award(id)).filter(Boolean);
}
