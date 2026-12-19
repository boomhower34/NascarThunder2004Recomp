import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMusic } from "../src/launcher/music-server.mjs";
import { encodeMusic } from "../src/launcher/music-encode.mjs";

test("music library accepts, lists, streams and removes MP3s", async t => {
  const here = await mkdtemp(join(tmpdir(), "nt04-music-"));
  const music = createMusic({ here });
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const server = http.createServer(async (req, res) => {
    try { if (!await music(req, res, new URL(req.url, "http://localhost"), { json })) json(res, 404, {}); }
    catch (e) { json(res, 400, { error: e.message }); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(here, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const add = (name, data) => fetch(`${base}/api/music?name=${encodeURIComponent(name)}`, { method: "POST", body: data });
  const mp3 = Buffer.from([0x49, 0x44, 0x33, 1, 2, 3, 4, 5]);

  assert.deepEqual(await (await fetch(base + "/api/music")).json(), { tracks: [] });
  assert.equal((await add("../bad.mp3", mp3)).status, 400);
  assert.equal((await add("bad.txt", mp3)).status, 400);
  assert.equal((await add("bad.mp3", Buffer.from("not an mp3"))).status, 400);
  assert.deepEqual(await readdir(join(here, "music")), []);

  const first = await (await add("First.mp3", mp3)).json();
  const second = await (await add("First.mp3", mp3)).json();
  assert.notEqual(first.id, second.id);
  assert.deepEqual((await (await fetch(base + "/api/music")).json()).tracks.map(t => t.name), ["First.mp3", "First.mp3"]);
  const track = `${base}/api/music/track?id=${first.id}`;
  const all = await fetch(track);
  assert.equal(all.headers.get("content-type"), "audio/mpeg");
  assert.deepEqual(Buffer.from(await all.arrayBuffer()), mp3);
  const partial = await fetch(track, { headers: { range: "bytes=2-4" } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), "bytes 2-4/8");
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), mp3.subarray(2, 5));
  assert.equal((await fetch(track, { headers: { range: "bytes=99-" } })).status, 416);
  assert.equal((await fetch(base + "/api/music/track?id=..%2Fsecret", { method: "DELETE" })).status, 400);
  const encoded = `${base}/api/music/encoded?id=${first.id}`;
  assert.equal((await fetch(encoded, { method: "PUT", body: Buffer.from("broken") })).status, 400);
  const samples = Float32Array.from({ length: 3000 }, (_, i) => 0.25 * Math.sin(i / 10));
  assert.equal((await fetch(encoded, { method: "PUT", body: encodeMusic(samples, samples, 44100) })).status, 200);
  assert.equal((await (await fetch(base + "/api/music")).json()).tracks.find(t => t.id === first.id).prepared, true);
  assert.deepEqual(Buffer.from(await (await fetch(track)).arrayBuffer()), mp3);
  assert.equal((await fetch(encoded, { method: "PUT", body: Buffer.from("broken") })).status, 400);
  assert.equal((await (await fetch(base + "/api/music")).json()).tracks.find(t => t.id === first.id).prepared, true);
  assert.equal((await fetch(track, { method: "DELETE" })).status, 200);
  assert.ok(!(await readdir(join(here, "music"))).some(f => f.startsWith(first.id)));
  assert.equal((await fetch(track)).status, 400);
  assert.equal((await (await fetch(base + "/api/music")).json()).tracks.length, 1);
});
