#!/usr/bin/env node
// race-relationship-cheat-selftest.mjs — test temporary ally and rival overrides.

import { createRaceRelationshipCheat } from "../src/game/race-relationship-cheat.mjs";
import { GameCode } from "../src/game/gamecode.mjs";

const check = (ok, message) => { if (!ok) throw new Error(message); };

function testMode(mode, targetResp, targetPrevious, status, raceSession) {
  const memory = new Map([[0x2f32d8, 1], [0x28a553, 4], [0x2bb110, 2], [0x28a56c, 7]]);
  for (const [i, crid] of [100, 101, 102, 103].entries()) memory.set(0x2dd200 + i * 16, crid);
  const mem = { r32: a => memory.get(a) ?? 0, r16: a => memory.get(a) ?? 0, r8: a => memory.get(a) ?? 0 };
  const aprp = { capacity: 8, rows: [{ PLID: 0, DRID: 11, RESP: 72, PRVR: 64 }] };
  const airp = { capacity: 8, rows: [{ ODID: 10, DRID: 11, RESP: 72 }] };
  const db = { tables: new Map([
    ["CARS", { rows: [
      { CRID: 100, DRID: 10, PLID: 0 },
      { CRID: 101, DRID: 11, PLID: -1 },
      { CRID: 102, DRID: 12, PLID: -1 },
      { CRID: 103, DRID: 13, PLID: 1 },
      { CRID: 104, DRID: 14, PLID: -1 },
    ] }],
    ["APRP", aprp],
    ["AIRP", airp],
  ]) };
  let process = 5, raceSetup = false;
  const messages = [];
  const game = { mem, db, processState: () => process, log: message => messages.push(message) };
  const cheat = createRaceRelationshipCheat(
    game,
    mode,
    () => raceSetup,
  );
  const tick = () => { for (let i = 0; i < 20; i++) cheat.tick(); };

  check(messages.some(m => m.includes(`${mode === "lucky" ? "Lucky" : "Unlucky"} Day: enabled`)), `${status} cheat reports its startup state`);
  tick();
  check(aprp.rows.length === 1 && aprp.rows[0].RESP === 72, `${status} is not applied during practice`);
  process = 10;
  memory.set(0x2bb110, raceSession);
  tick();
  check(aprp.rows.length === 6, `only active field opponents get player relationship rows for ${status}`);
  check(aprp.rows.filter(r => r.RESP === targetResp && r.PRVR === targetPrevious).length === 6, `APRP relationships set to maximum ${status}`);
  check(!aprp.rows.some(r => r.DRID === 14), "drivers outside the field are unchanged");
  check(aprp.rows.some(r => r.PLID === 0 && r.DRID === 13), `other local players are included in ${status}`);
  check(airp.rows.length === 10 && airp.rows.every(r => r.RESP === targetResp), `both AIRP directions set to maximum ${status}`);
  check(messages.some(m => m.includes(`${status} set`)), `active cheat reports which drivers were updated for ${status}`);

  process = 5;
  tick();
  check(aprp.rows.length === 1, "temporary rows are removed when the race process ends");
  check(aprp.rows[0].RESP === 72 && aprp.rows[0].PRVR === 64, "pre-existing APRP values are restored");
  check(airp.rows.length === 1 && airp.rows[0].RESP === 72, "pre-existing AIRP values are restored");
  check(airp.capacity === 8, "AIRP table capacity is restored");

  raceSetup = true;
  game.onBeforeRelationshipRead();
  check(aprp.rows.length === 6 && airp.rows.length === 10, `${status} is applied during the race screen`);
  check(messages.some(m => m.includes(`${status} set`)) && messages.some(m => m.includes("ready before the game reads")),
    `${status} is active before the game reads relationship data`);
  raceSetup = false;
  tick();
  check(aprp.rows.length === 1 && airp.rows.length === 1, "relationships are restored after leaving the race screen");
}

testMode("unlucky", 0, 100, "rivals", 3);
testMode("lucky", 100, 0, "allies", 1);

function testRelationshipReadHook() {
  let query = "select 'PSER' from 'PRPA'", reads = 0;
  const game = Object.create(GameCode.prototype);
  game.mem = { cstr: () => query };
  game.parsed = new Map();
  game.db = { exec: () => ({ rows: [{}] }) };
  game.onBeforeRelationshipRead = () => reads++;
  const call = () => game.query({ arg: i => i === 1 ? 1 : 0, r: [0, 0, 0, 0, 0] });

  call();
  check(reads === 1, "the relationship cheat runs before an APRP query");
  query = "select 'DRID' from 'RVRD'";
  call();
  check(reads === 1, "unrelated database queries do not trigger the relationship hook");
}

testRelationshipReadHook();
console.log("race relationship cheat self-test passed");
