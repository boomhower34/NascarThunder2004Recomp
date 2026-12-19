#!/usr/bin/env node
// usage: node tests/uis-save-text-selftest.mjs <Data folder>
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { openScreen } from "../src/game/uis-run.mjs";

const dataDir = process.argv[2];
if (!dataDir) throw new Error("usage: node tests/uis-save-text-selftest.mjs <Data folder>");
const exe = readFileSync(join(dirname(resolve(dataDir)), "default.exe"));
const saveDir = mkdtempSync(join(tmpdir(), "nt04-save-text-"));
try {
  const r = openScreen(dataDir, "flow", 0, { time: 3000, presses: [7, 0], gap: 3000, saveDir });
  const mem = r.vm.mem;
  for (const addr of [0x203ab8, 0x203ce8, 0x203d10, 0x20413c, 0x2041c8, 0x204254, 0x2042ec]) {
    const offset = addr - 0x10000, end = exe.indexOf(0, offset);
    const original = exe.toString("latin1", offset, end);
    assert.match(original, /\bXbox\b/i);
    assert.equal(mem.cstr(addr), original.replace(/\bXbox(?:\s+(?:Console|System))?\b/gi, "PC"));
  }
  const messages = new Set();
  for (let i = 0; i < 200; i++) {
    r.vm.runFor(100);
    for (const sc of r.vm.screens) for (const st of sc.layout.states) for (const child of st.children) for (const item of child.items) {
      if (item.type !== 6) continue;
      const rec = mem.r32(sc.base + item.data + 0x20);
      if (rec) messages.add(mem.cstr(mem.r32(rec + 8)));
    }
  }
  assert(messages.has("Do not turn off your PC."), "autosave should display the PC message");
  assert(![...messages].some(text => /\bXbox\b/i.test(text)), "autosave should not display Xbox");
  console.log("save dialog text: passed");
} finally {
  rmSync(saveDir, { recursive: true, force: true });
}
