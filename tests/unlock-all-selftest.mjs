import assert from "node:assert/strict";
import { GameCode } from "../src/game/gamecode.mjs";
import { createTrackSelect } from "../src/game/uis-natives-tracksel.mjs";

const cards = { rows: [
  { CRDN: 5, CLVL: 0 },
  { CRDN: 10, CLVL: 0 },
  { CRDN: 10, CLVL: 2 },
  { CRDN: -1, CLVL: 4 },
  { CRDN: 12, CLVL: -1 },
] };
const unlocked = { capacity: 1, rows: [{ PRID: 0, CRDN: 5, CLVL: 0, CRDE: 1 }] };
const races = { rows: [{ RAID: 1, RSEL: 0 }, { RAID: 2, RSEL: 1 }] };
let invalidations = 0;
const logs = [];
const game = Object.create(GameCode.prototype);
game.config = { unlockAll: true };
game.db = { tables: new Map([["CARD", cards], ["ULCD", unlocked], ["RACE", races]]), invalidate() { invalidations++; } };
game.hooks = new Map();
game.log = message => logs.push(message);

game.unlockAllHook();
assert.equal(game.hooks.has(0x16840), true);
assert.equal(game.unlockFill(), 7);
assert.equal(unlocked.rows.length, 8);
assert.equal(unlocked.capacity, 8);
assert.equal(unlocked.rows.find(r => r.PRID === 3 && r.CRDN === 10).CLVL, 2);
assert.deepEqual(races.rows.map(r => r.RSEL), [1, 1]);
assert.equal(invalidations, 1);
assert.match(logs[0], /7 Thunder Plate rows added, 1 race unlocked/);

assert.equal(game.unlockFill(), 0);
assert.equal(invalidations, 1);
races.rows[0].RSEL = 0;
const logCount = logs.length;
assert.equal(game.unlockRaces(true), 1);
assert.deepEqual(races.rows.map(r => r.RSEL), [1, 1]);
assert.equal(logs.length, logCount);
assert.equal(invalidations, 2);
let unlockPassCalls = 0;
game.nested = address => {
  assert.equal(address, 0x16840);
  assert.equal(game.hooks.has(address), false);
  unlockPassCalls++;
  races.rows[0].RSEL = 0;
  return 42;
};
const unlockPass = game.hooks.get(0x16840);
assert.equal(unlockPass(), 42);
assert.equal(unlockPassCalls, 1);
assert.equal(game.hooks.get(0x16840), unlockPass);
assert.deepEqual(races.rows.map(r => r.RSEL), [1, 1]);
assert.equal(invalidations, 3);

let trackListUnlocked = false;
const trackSelect = createTrackSelect({
  state: { profile: 0 },
  setStr() {},
  unlockAll() { trackListUnlocked = true; },
  sql(query) {
    if (query.includes("'DHPT'") && query.startsWith("declare")) assert.equal(trackListUnlocked, true);
    return query.includes("'DHPT'") && query.startsWith("declare") ? { cursor: { ctxs: [] } } : null;
  },
});
trackSelect[0x80000006]({ args: [0, 0, 0], vm: { mem: { w32() {} } } });
assert.equal(trackListUnlocked, true);

console.log("unlock-all checks passed");
