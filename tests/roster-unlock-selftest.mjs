import assert from "node:assert/strict";
import { unlockRosterCars } from "../src/game/nt04-config.mjs";

const cars = { rows: [
  { CRID: 1, CTYP: 2 },
  { CRID: 250, CTYP: 4 },
  { CRID: 251, CTYP: 3 },
  { CRID: 252, CTYP: 9 },
] };
const uldr = { capacity: 4, rows: [{ PRID: 0, CRID: 1 }, { PRID: 0, CRID: 250 }] };
const db = { tables: new Map([["CARS", cars], ["ULDR", uldr]]), invalidate() {} };
const roster = { drivers: [250, 251, 252].map(crid => ({ car: { crid } })) };

unlockRosterCars(db, roster);
assert.equal(uldr.capacity >= 12, true);
assert.equal(uldr.rows.filter(r => r.CRID === 250).length, 4);
assert.equal(uldr.rows.filter(r => r.CRID === 251).length, 4);
assert.equal(uldr.rows.filter(r => r.CRID === 252).length, 0);
assert.equal(uldr.rows.filter(r => r.CRID === 1).length, 1);
unlockRosterCars(db, roster);
assert.equal(uldr.rows.length, 9);

uldr.capacity = 4;
uldr.rows = [];
unlockRosterCars(db, roster);
assert.equal(uldr.capacity >= 12, true);
assert.equal(uldr.rows.length, 0);
console.log("roster unlock checks passed");
