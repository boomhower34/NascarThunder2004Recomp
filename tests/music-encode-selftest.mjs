import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeMusic } from "../src/launcher/music-encode.mjs";
import { EaAdpcm, eaChunks, eaAudioHeader } from "../src/game/ea-mad.mjs";
import { applyCustomMusic, validateEncodedMusic } from "../src/game/custom-music.mjs";

test("converted streams decode across packet boundaries and preserve stereo", () => {
  const rate = 44100, length = 6101;
  const left = Float32Array.from({ length }, (_, i) => 0.6 * Math.sin(i * 2 * Math.PI * 440 / rate));
  const right = Float32Array.from({ length }, (_, i) => 0.3 * Math.sin(i * 2 * Math.PI * 733 / rate));
  const data = Buffer.from(encodeMusic(left, right, rate)), chunks = eaChunks(data);
  validateEncodedMusic(data);
  assert.deepEqual(chunks.map(x => x.tag), ["SCHl", "SCCl", "SCDl", "SCDl", "SCDl", "SCEl"]);
  const header = eaAudioHeader(data, 0, 48);
  assert.equal(header.channels, 2); assert.equal(header.rate, rate);
  const decoder = new EaAdpcm(2), decoded = [[], []];
  for (const c of chunks.filter(c => c.tag === "SCDl")) {
    const samples = decoder.decode(data, c.off + 8, c.len - 8);
    for (let ch = 0; ch < 2; ch++) decoded[ch].push(...samples[ch]);
  }
  assert.equal(decoded[0].length, Math.ceil(length / 28) * 28);
  for (const [ch, source] of [left, right].entries()) {
    let error = 0;
    for (let i = 0; i < length; i++) error += (decoded[ch][i] - source[i]) ** 2;
    assert.ok(Math.sqrt(error / length) < 0.015);
  }
  const damaged = Buffer.from(data); damaged[84] = 0xf0;
  assert.throws(() => validateEncodedMusic(damaged), /Invalid/);
  assert.throws(() => validateEncodedMusic(data.subarray(0, -1)), /Invalid/);
  assert.throws(() => encodeMusic(new Float32Array(0), new Float32Array(0), rate), /Unsupported/);
});

test("custom music rows are rebuilt without duplicating or saving stale playlist entries", () => {
  const stock = { MRID: 0, MSID: 0, MSKI: 0, ARTI: "Artist", MSON: "Song", MATN: "Album" };
  const songs = { rows: [stock], capacity: 1 }, playlist = { rows: [{ MSID: 0, MSKI: 0, MGSP: 1 }, { MSID: 65536, MSKI: 0, MGSP: 1 }], capacity: 20 };
  const db = { tables: new Map([["MSON", songs], ["MPLA", playlist]]), invalidate() {} };
  applyCustomMusic(db, [{ name: "Custom" }], 34);
  assert.deepEqual(songs.rows.map(r => [r.MRID, r.MSID]), [[0, 0], [34, 65536]]);
  assert.deepEqual(playlist.rows.map(r => r.MSID), [0]);
  applyCustomMusic(db, [{ name: "Custom" }], 34);
  assert.equal(songs.rows.length, 2);
  applyCustomMusic(db, [], 0);
  assert.deepEqual(songs.rows, [stock]);
});
