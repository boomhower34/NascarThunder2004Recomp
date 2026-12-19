import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { skipMusic } from "../src/game/music-skip.mjs";

test("skip advances only an active playlist with another track", () => {
  const calls = [], values = new Map([[0x2d9804, 3], [0x2d9808, 2]]);
  const game = { mem: { r32: a => values.get(a) }, nested: a => calls.push(a) };
  assert.equal(skipMusic(game), true);
  assert.deepEqual(calls, [0xc4c70, 0xc4d10]);
  calls.length = 0;
  values.set(0x2d9808, 1);
  assert.equal(skipMusic(game), false);
  values.set(0x2d9808, 2); values.set(0x2d9804, 1);
  assert.equal(skipMusic(game), false);
  assert.deepEqual(calls, []);
});

test("R3 sends one skip per press, even when assigned to the leaderboard", () => {
  const src = readFileSync(new URL("../src/render/play-client.js", import.meta.url), "utf8");
  const start = src.indexOf("const boardHeld = new Set();"), end = src.indexOf("\nsetInterval(() => { pollBoardButton()", start);
  assert.ok(start >= 0 && end > start);
  let pads = [], sent = [], boardTabs = 0;
  const context = { boardButton: 11, allPads: () => pads, gamepads: () => pads, wheelProfile: gp => gp.profile,
    raceBoard: { nextTab: () => boardTabs++ }, ws: { readyState: 1, send: s => sent.push(JSON.parse(s)) } };
  runInNewContext(src.slice(start, end) + "\nthis.poll = () => { pollBoardButton(); pollMusicSkip(); };", context);
  const gp = { index: 0, buttons: Array.from({ length: 12 }, () => ({ pressed: false, value: 0 })) };
  pads = [gp];
  context.poll(); gp.buttons[11].pressed = true; context.poll(); context.poll();
  assert.deepEqual(sent, [{ t: "musicSkip" }]);
  assert.equal(boardTabs, 1);
  gp.buttons[11].pressed = false; context.poll(); gp.buttons[11].pressed = true; context.poll();
  assert.equal(sent.length, 2);
  pads = []; context.poll(); pads = [gp]; context.poll();
  assert.equal(sent.length, 3);
  gp.profile = { buttons: { RTHUMB: 5 } }; gp.buttons[11].pressed = false; gp.buttons[5].pressed = false; context.poll();
  gp.buttons[5].pressed = true; context.poll();
  assert.equal(sent.length, 4);
});
