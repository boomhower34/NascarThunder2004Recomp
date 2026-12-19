import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { validateEncodedMusic } from "../game/custom-music.mjs";

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_ENCODED_BYTES = 160 * 1024 * 1024;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function createMusic({ here }) {
  const root = join(here, "music");
  const path = (id, ext) => join(root, id + ext);
  const busy = new Set();
  async function list() {
    let files;
    try { files = await readdir(root); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
    const tracks = [];
    for (const file of files.filter(f => f.endsWith(".json")).sort()) {
      const id = file.slice(0, -5);
      if (!ID.test(id)) continue;
      const name = JSON.parse(await readFile(path(id, ".json"), "utf8")).name;
      if (typeof name !== "string") throw new Error(`Invalid music metadata: ${file}`);
      await stat(path(id, ".mp3"));
      let prepared = false;
      try { await stat(path(id, ".ea")); prepared = true; } catch (e) { if (e.code !== "ENOENT") throw e; }
      tracks.push({ id, name, prepared });
    }
    return tracks.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  return async (req, res, url, { json }) => {
    if (url.pathname !== "/api/music" && url.pathname !== "/api/music/track" && url.pathname !== "/api/music/encoded") return false;
    if (url.pathname === "/api/music" && req.method === "GET") {
      json(res, 200, { tracks: await list() }); return true;
    }
    if (url.pathname === "/api/music" && req.method === "POST") {
      const name = url.searchParams.get("name") ?? "";
      if (!name || name.length > 200 || !/\.mp3$/i.test(name) || /[\\/\x00-\x1f]/.test(name)) throw new Error("Choose an MP3 file with a valid name.");
      if ((await list()).length >= 100) throw new Error("The music library supports up to 100 tracks.");
      const length = Number(req.headers["content-length"]);
      if (length > MAX_BYTES) throw new Error("MP3 files must be 100 MiB or smaller.");
      await mkdir(root, { recursive: true });
      const id = randomUUID(), temp = path(id, ".tmp"), audio = path(id, ".mp3"), meta = path(id, ".json");
      let size = 0, prefix = Buffer.alloc(0);
      const limit = new Transform({ transform(chunk, encoding, cb) {
        size += chunk.length;
        if (size > MAX_BYTES) return cb();
        if (prefix.length < 3) prefix = Buffer.concat([prefix, chunk.subarray(0, 3 - prefix.length)]);
        cb(null, chunk);
      } });
      try {
        await pipeline(req, limit, createWriteStream(temp, { flags: "wx" }));
        if (size > MAX_BYTES) throw new Error("MP3 files must be 100 MiB or smaller.");
        if (prefix.length < 3 || !(prefix.toString("ascii") === "ID3" || (prefix[0] === 0xff && (prefix[1] & 0xe0) === 0xe0))) throw new Error("The file does not look like an MP3.");
        await rename(temp, audio);
        await writeFile(meta, JSON.stringify({ name }), { flag: "wx" });
      } catch (e) {
        await Promise.all([rm(temp, { force: true }), rm(audio, { force: true }), rm(meta, { force: true })]);
        throw e;
      }
      json(res, 200, { id, name }); return true;
    }
    if (url.pathname === "/api/music/encoded" && req.method === "PUT") {
      const id = url.searchParams.get("id") ?? "";
      if (!ID.test(id)) throw new Error("Invalid track ID.");
      if (Number(req.headers["content-length"]) > MAX_ENCODED_BYTES) throw new Error("Converted track is too large.");
      if (busy.has(id)) throw new Error("This track is already being changed.");
      busy.add(id);
      const temp = path(id, `.${randomUUID()}.tmp`);
      let size = 0;
      const limit = new Transform({ transform(chunk, encoding, cb) {
        size += chunk.length;
        if (size > MAX_ENCODED_BYTES) return cb(new Error("Converted track is too large."));
        cb(null, chunk);
      } });
      try {
        await stat(path(id, ".json"));
        await pipeline(req, limit, createWriteStream(temp, { flags: "wx" }));
        validateEncodedMusic(await readFile(temp));
        await stat(path(id, ".json"));
        await rename(temp, path(id, ".ea"));
      } finally { try { await rm(temp, { force: true }); } finally { busy.delete(id); } }
      json(res, 200, { ok: true }); return true;
    }
    if (url.pathname === "/api/music/track") {
      const id = url.searchParams.get("id") ?? "";
      if (!ID.test(id)) throw new Error("Invalid track ID.");
      if (req.method === "DELETE") {
        if (busy.has(id)) throw new Error("This track is already being changed.");
        busy.add(id);
        try { await stat(path(id, ".json")); await rm(path(id, ".ea"), { force: true }); await rm(path(id, ".mp3")); await rm(path(id, ".json")); }
        finally { busy.delete(id); }
        json(res, 200, { ok: true }); return true;
      }
      if (req.method === "GET") {
        const file = path(id, ".mp3"), { size } = await stat(file);
        const range = req.headers.range;
        let start = 0, end = size - 1;
        if (range) {
          const m = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!m || (!m[1] && !m[2])) { res.writeHead(416, { "content-range": `bytes */${size}` }); res.end(); return true; }
          if (!m[1]) { const suffix = Number(m[2]); start = Math.max(0, size - suffix); }
          else { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) {
            res.writeHead(416, { "content-range": `bytes */${size}` }); res.end(); return true;
          }
        }
        const headers = { "content-type": "audio/mpeg", "accept-ranges": "bytes", "content-length": end - start + 1, "cache-control": "no-store" };
        if (range) headers["content-range"] = `bytes ${start}-${end}/${size}`;
        res.writeHead(range ? 206 : 200, headers);
        const stream = createReadStream(file, { start, end });
        stream.on("error", e => res.destroy(e)); stream.pipe(res);
        return true;
      }
    }
    json(res, 405, { error: "Method not allowed" }); return true;
  };
}
