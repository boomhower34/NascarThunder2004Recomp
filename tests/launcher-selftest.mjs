import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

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
  const nav = page.match(/<nav>[\s\S]*?<\/nav>/g);
  assert.equal(nav?.length, 1);
  assert.match(nav[0], /data-tab="music"/);
  assert.match(nav[0], /data-tab="cheat"/);
  assert.match(page, /<section id="music">[\s\S]*?<ul id="musicList"><\/ul>\s*<\/div>\s*<\/section>\s*<section id="cheat">/);
});
