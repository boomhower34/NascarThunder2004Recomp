import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { ACHIEVEMENTS } from "../src/game/achievements.mjs";

test("launcher starts and serves separate Music and Cheat tabs", { timeout: 90000 }, async t => {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));

  const launcher = spawn(process.execPath, [fileURLToPath(new URL("../launcher.mjs", import.meta.url)), "--port", String(port), "--no-open"]);
  t.after(() => launcher.kill());
  let output = "";
  launcher.stdout.on("data", data => { output += data; });
  launcher.stderr.on("data", data => { output += data; });
  await new Promise((resolve, reject) => {
    launcher.stdout.on("data", () => { if (output.includes("NASCAR Thunder 2004 launcher:")) resolve(); });
    launcher.on("error", reject);
    launcher.on("exit", code => reject(new Error(`Launcher exited (${code}): ${output}`)));
  });

  const response = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(response.status, 200);
  const page = await response.text();
  const script = page.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script);
  assert.doesNotThrow(() => new Script(script[1]));
  const nav = page.match(/<nav>[\s\S]*?<\/nav>/g);
  assert.equal(nav?.length, 1);
  assert.match(nav[0], /data-tab="music"/);
  assert.match(nav[0], /data-tab="cheat">Cheats/);
  assert.match(nav[0], /data-tab="achievements"/);
  assert.match(page, /<section id="achievements">/);
  assert.match(page, /id="achReset"/);
  assert.match(page, /\/api\/achievements\/reset/);
  const playTab = page.match(/<section id="play"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
  const cheatsTab = page.match(/<section id="cheat">([\s\S]*?)<\/section>/)?.[1] ?? "";
  assert.match(playTab, /id="gboot"/);
  assert.doesNotMatch(playTab, /id="gunlock"/);
  assert.match(cheatsTab, /id="gunlock"/);
  assert.match(page, /<section id="music">[\s\S]*?<ul id="musicList"><\/ul>\s*<\/div>\s*<\/section>\s*<section id="cheat">/);
  assert.match(page, /id="cmoneyAdd"/);
  assert.match(page, /id="cmoneyRemove"/);
  const achievements = await fetch(`http://127.0.0.1:${port}/api/achievements`);
  assert.equal(achievements.status, 200);
  assert.deepEqual((await achievements.json()).map(a => a.id), ACHIEVEMENTS.map(a => a.id));
  const unavailable = await fetch(`http://127.0.0.1:${port}/api/career-money`);
  assert.equal(unavailable.status, 400);
  assert.match((await unavailable.json()).error, /Start the game/);
  for (const body of [{ action: "add", amount: 0 }, { action: "remove", amount: 1.5 }, { action: "set", amount: 5 }]) {
    const invalid = await fetch(`http://127.0.0.1:${port}/api/career-money`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /whole-dollar amount/);
  }
});
