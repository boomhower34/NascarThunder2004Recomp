import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { careerMoney } from "../src/game/career-money.mjs";
import { openScreen } from "../src/game/uis-run.mjs";

const focus = { group: 9, screen: 0 };
function database(balance = 60000) {
  return { tables: new Map([["GINF", { rows: [{ GMOD: 2 }] }], ["CARE", { rows: [{ EARN: balance }] }]]),
    writes: 0, invalidate() { this.writes++; } };
}

test("career money adds and removes dollars without wrapping", () => {
  const db = database();
  assert.deepEqual(careerMoney(db, focus), { balance: 60000 });
  assert.deepEqual(careerMoney(db, focus, 100000), { balance: 160000 });
  assert.deepEqual(careerMoney(db, focus, -200000), { balance: -40000 });
  assert.equal(db.writes, 2);
  for (const change of [0, 1.5, NaN, 2147483648]) assert.throws(() => careerMoney(db, focus, change));
  db.tables.get("CARE").rows[0].EARN = 2147483647;
  assert.throws(() => careerMoney(db, focus, 1), /range/);
  db.tables.get("CARE").rows[0].EARN = -2147483648;
  assert.throws(() => careerMoney(db, focus, -1), /range/);
  assert.equal(db.writes, 2);
});

test("career money requires an active career main menu", () => {
  const db = database();
  assert.throws(() => careerMoney(db, { group: 9, screen: 2 }, 100), /main menu/);
  db.tables.get("GINF").rows[0].GMOD = 1;
  assert.throws(() => careerMoney(db, focus, 100), /main menu/);
  db.tables.get("GINF").rows[0].GMOD = 2;
  db.tables.get("CARE").rows = [];
  assert.throws(() => careerMoney(db, focus, 100), /unavailable/);
  assert.equal(db.writes, 0);
});

const data = resolve("Data");
const hasGame = existsSync(join(data, "UIS_ALL.DAT")) && existsSync(resolve("default.exe"));
test("running game responds to a career money request", { skip: !hasGame, timeout: 90000 }, async t => {
  const saveDir = mkdtempSync(join(tmpdir(), "nt04-career-ipc-"));
  const child = fork(resolve("src", "main.mjs"), [data, "--boot", "menu", "--port", "0"], {
    stdio: ["ignore", "ignore", "pipe", "ipc"],
    env: { ...process.env, NT04_WINDOW: "0", NT04_DIRECT_BOOT: "1", NT04_GL_WORKER: "0", NT04_USER: saveDir, NT04_SAVE: saveDir },
  });
  let errors = "";
  child.stderr.on("data", chunk => { errors += chunk; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { child.kill(); await once(child, "exit"); }
    rmSync(saveDir, { recursive: true, force: true });
  });
  const response = new Promise((resolve, reject) => {
    child.once("message", resolve);
    child.once("error", reject);
    child.once("exit", code => reject(new Error(`Game exited (${code}): ${errors}`)));
  });
  child.send({ type: "career-money", id: 1, change: 100, deadline: Date.now() + 60000 });
  assert.match((await response).error, /career's main menu/);
});

test("career money survives the game's save and load", { skip: !hasGame, timeout: 180000 }, () => {
  const saveDir = mkdtempSync(join(tmpdir(), "nt04-career-money-"));
  const config = { tables: [{ table: "CSYS", where: {}, set: { ASAV: 0 } }] };
  const presses = [3, 0, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 6, 0, 5, 0, 0, 9, 2, 0, 6, 0, 0, 0, 0, 2, 0, 5, 0, 0, 2, 0, 5, 0, 0, 2, 0, 5, 0, 0, 2, 0, 5, 0, 0, 2, 0, 6, 5, 0];
  try {
    const game = openScreen(data, 0, 5, { args: [101], time: 2000, config, presses, gap: 2500, saveDir });
    const db = game.game.game.db;
    assert.deepEqual(careerMoney(db, game.vm.focus), { balance: 60000 });
    assert.deepEqual(careerMoney(db, game.vm.focus, 250000), { balance: 310000 });
    assert.deepEqual(careerMoney(db, game.vm.focus, -10000), { balance: 300000 });
    for (const p of [0, 6]) { game.vm.press(p, 0); game.vm.runFor(2500); }
    const menu = game.vm.focus;
    assert.equal(menu?.group, 9); assert.equal(menu?.screen, 0);
    const text = menu.layout.states.flatMap(state => state.children.flatMap(child => child.items))
      .filter(item => item.type === 6).map(item => {
        const rec = game.vm.mem.r32(menu.base + item.data + 0x20);
        return rec ? game.vm.mem.cstr(game.vm.mem.r32(rec + 8)).trim() : "";
      });
    assert.ok(text.includes("Bank: $300 K"));
    for (const p of [11, 5, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0]) { game.vm.press(p, 0); game.vm.runFor(2500); }

    const loaded = openScreen(data, 0, 5, { args: [101], time: 2000, config, saveDir });
    for (const p of [3, 0, 3, 3, 3, 3, 0, 3, 0, 0, 0]) { loaded.vm.press(p, 0); loaded.vm.runFor(3000); }
    loaded.vm.runFor(3000); loaded.vm.press(0, 0); loaded.vm.runFor(3000);
    assert.deepEqual(careerMoney(loaded.game.game.db, loaded.vm.focus), { balance: 300000 });
  } finally { rmSync(saveDir, { recursive: true, force: true }); }
});
