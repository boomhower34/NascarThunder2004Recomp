import { readdirSync, readFileSync, statSync, closeSync } from "node:fs";
import { join } from "node:path";
import { FileBytes } from "./file-bytes.mjs";

export const MUSIC_ID_BASE = 0x10000;
export const MAX_CUSTOM_MUSIC = 100;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function validateEncodedMusic(b) {
  const invalid = () => { throw new Error("Invalid converted music stream."); };
  if (b.length < 80 || b.length > 160 * 1024 * 1024) invalid();
  const h = b.subarray(0, 60), signature = Buffer.from("505407000601650b0102fd8504", "hex");
  if (h.toString("ascii", 0, 4) !== "SCHl" || h.readUInt32LE(4) !== 48 || !h.subarray(8, 21).equals(signature) ||
      h.toString("hex", 25, 30) !== "8201028403" || h.toString("hex", 33, 48) !== "a0010a8c01249c02f8009d020800ff" ||
      h.toString("ascii", 48, 52) !== "SCCl" || h.readUInt32LE(52) !== 12) invalid();
  const frames = h.readUInt32BE(21), rate = h.readUIntBE(30, 3), expected = h.readUInt32LE(56);
  if (!frames || frames % 28 || rate < 8000 || rate > 48000 || frames / rate > 20 * 60 + 1 ||
      expected !== Math.ceil(frames / 2940)) invalid();
  let pos = 60, done = 0, packets = 0;
  while (done < frames) {
    if (pos + 20 > b.length) invalid();
    const head = b.subarray(pos, pos + 20), n = head.readUInt32LE(8), size = head.readUInt32LE(4);
    const channelSize = Math.ceil((4 + n / 28 * 15) / 4) * 4;
    if (head.toString("ascii", 0, 4) !== "SCDl" || n !== Math.min(2940, frames - done) ||
        size !== 20 + 2 * channelSize || pos + size > b.length || head.readUInt32LE(12) !== 0 ||
        head.readUInt32LE(16) !== channelSize) invalid();
    const packet = b.subarray(pos, pos + size);
    for (let c = 0; c < 2; c++) for (let j = 0; j < n / 28; j++) {
      const code = packet[24 + c * channelSize + j * 15];
      if ((code >> 4) > 3 || (code & 15) > 12) invalid();
    }
    pos += size; done += n; packets++;
  }
  const end = b.subarray(pos, pos + 8);
  if (packets !== expected || pos + 8 !== b.length || end.length !== 8 || end.toString("ascii", 0, 4) !== "SCEl" || end.readUInt32LE(4) !== 8) invalid();
}

export function loadCustomMusic(root, log) {
  let names;
  try { names = readdirSync(root); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
  const tracks = [];
  for (const file of names.filter(n => n.endsWith(".json")).sort()) {
    const id = file.slice(0, -5);
    if (!ID.test(id)) continue;
    const path = join(root, id + ".ea");
    let bytes;
    try {
      const meta = JSON.parse(readFileSync(join(root, file), "utf8"));
      if (typeof meta.name !== "string") throw new Error("invalid metadata");
      bytes = new FileBytes(path);
      statSync(join(root, id + ".mp3"));
      validateEncodedMusic(bytes);
      bytes.blocks.clear();
      if (tracks.length >= MAX_CUSTOM_MUSIC) { closeSync(bytes.fd); log(`custom music: only the first ${MAX_CUSTOM_MUSIC} tracks can be played`); break; }
      tracks.push({ id, name: meta.name.replace(/\.mp3$/i, "").slice(0, 30), path, size: bytes.length, data: bytes });
    } catch (e) {
      if (bytes) closeSync(bytes.fd);
      if (e.code !== "ENOENT" || bytes) log(`custom music ${id}: ${e.message}`);
    }
  }
  return tracks;
}

export function applyCustomMusic(db, tracks, archiveCount) {
  const songs = db?.tables.get("MSON"), playlist = db?.tables.get("MPLA");
  if (!songs || !playlist) return;
  const custom = id => Number.isInteger(id) && id >= MUSIC_ID_BASE && id < MUSIC_ID_BASE + MAX_CUSTOM_MUSIC;
  songs.rows = songs.rows.filter(r => !custom(r.MSID));
  playlist.rows = playlist.rows.filter(r => !custom(r.MSID));
  for (const [i, track] of tracks.entries()) songs.rows.push({ MRID: archiveCount + i, MSID: MUSIC_ID_BASE + i, MSKI: 0, ARTI: "Custom music", MSON: track.name, MATN: "Custom music" });
  songs.capacity = Math.max(songs.capacity, songs.rows.length);
  db.invalidate?.();
}
