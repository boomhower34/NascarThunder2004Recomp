import { strict as assert } from "node:assert";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { achievementList, createAchievements, observeAchievements } from "../src/game/achievements.mjs";
import { createRaceHud } from "../src/game/race-hud.mjs";

const root = mkdtempSync(join(tmpdir(), "nt04-achievements-"));
try {
  const save = join(root, "save"), other = join(root, "other");
  const a = createAchievements(save);
  assert.equal(achievementList(save).filter(x => x.unlockedAt).length, 0);
  assert.deepEqual(observeAchievements(a, { screens: [{ group: 9, screen: 1 }] }), []);
  const race = (session, player, laps, best) => ({ active: true, timed: true, session, board: [{ player, laps, best }] });
  for (const r of [race("Practice", true, 1, 30), race("Qualifying", false, 1, 30), race("Qualifying", true, 0, null)]) {
    assert.deepEqual(observeAchievements(a, { race: r }), []);
  }
  assert.equal(observeAchievements(a, { race: race("Qualifying", true, 1, 30) })[0].id, "qualifying");
  assert.equal(observeAchievements(a, { screens: [{ group: 9, screen: 0 }] })[0].id, "career");
  const saved = readFileSync(join(save, "achievements.json"), "utf8");
  assert.deepEqual(observeAchievements(createAchievements(save), { screens: [{ group: 9, screen: 0 }], race: race("Qualifying", true, 2, 29) }), []);
  assert.equal(readFileSync(join(save, "achievements.json"), "utf8"), saved);
  assert.equal(achievementList(save).filter(x => x.unlockedAt).length, 2);
  assert.equal(achievementList(other).filter(x => x.unlockedAt).length, 0);
  const words = new Map([[0x2f32d8, 0x1000], [0x1000, 3], [0x2bb110, 1], [0x2dd200, 1], [0x2dd210, 0xffffffff]]);
  const bits = n => new Uint32Array(new Float32Array([n]).buffer)[0];
  const rows = new Map([["GINF", [{ GMOD: 0, RAID: 1 }]], ["CARS", [{ CRID: 1, DRID: 1, PLID: 0, CNUM: 20 }]],
    ["DRVR", [{ DRID: 1, FNAM: "Player", LNAM: "One" }]]]);
  const hud = createRaceHud({ mem: { r32: p => words.get(p) ?? 0, r16: p => p === 0x295216 ? 20 : 0, r8: p => p === 0x28a553 ? 1 : 0 },
    db: { tables: new Map([...rows].map(([name, data]) => [name, { rows: data }])) }, processState: () => 10 });
  const fresh = createAchievements(join(root, "hud"));
  words.set(0x1054, bits(9999)); hud.sample(0);
  words.set(0x105c, 1); words.set(0x1054, bits(0)); hud.sample(100);
  for (let ms = 200; ms < 30100; ms += 100) { words.set(0x1054, bits((ms - 100) / 1000)); hud.sample(ms); }
  words.set(0x105c, 2); words.set(0x1054, bits(0));
  let message = hud.sample(30100);
  if (!message) message = hud.sample(30600);
  assert.equal(observeAchievements(fresh, { race: message })[0].id, "qualifying");
  const qualifyingWords = new Map([[0x2f32d8, 0x1000], [0x1000, 15], [0x2bb110, 0]]);
  const qualifyingHud = createRaceHud({ mem: { r32: p => qualifyingWords.get(p) ?? 0, r16: () => 0, r8: () => 43 },
    db: { tables: new Map() }, processState: () => 10 });
  const actual = createAchievements(join(root, "qualifying-state"));
  assert.equal(qualifyingHud.sample(0), null);
  qualifyingWords.set(0x2bb110, 1);
  qualifyingWords.set(0x1054, bits(9999)); qualifyingHud.sample(100);
  qualifyingWords.set(0x105c, 1); qualifyingWords.set(0x1054, bits(0)); qualifyingHud.sample(200);
  for (let ms = 300; ms <= 30100; ms += 100) {
    qualifyingWords.set(0x1054, bits((ms - 200) / 1000));
    const sample = qualifyingHud.sample(ms);
    if (sample) assert.deepEqual(observeAchievements(actual, { race: sample }), []);
  }
  qualifyingWords.set(0x1000, 7);
  qualifyingWords.set(0x105c, 2); qualifyingWords.set(0x1054, bits(0));
  message = qualifyingHud.sample(30200);
  assert.equal(observeAchievements(actual, { race: message })[0].id, "qualifying");
  assert.equal(achievementList(join(root, "qualifying-state")).find(x => x.id === "qualifying").unlockedAt !== null, true);
  const blocked = join(root, "blocked"), retry = createAchievements(join(blocked, "save"));
  writeFileSync(blocked, "not a directory");
  assert.throws(() => observeAchievements(retry, { screens: [{ group: 9, screen: 0 }] }));
  rmSync(blocked); mkdirSync(blocked);
  assert.equal(observeAchievements(retry, { screens: [{ group: 9, screen: 0 }] })[0].id, "career");
  mkdirSync(other);
  writeFileSync(join(other, "achievements.json"), "{bad");
  assert.throws(() => createAchievements(other), SyntaxError);
  assert.equal(readFileSync(join(other, "achievements.json"), "utf8"), "{bad");
  console.log("achievements self-test passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}
