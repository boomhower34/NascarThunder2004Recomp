// build-window.mjs — builds the game window add-on (src/native/nt04-window.c) for Windows, Linux and macOS with clang
// and lld (no C library, no SDL or GL import libraries: see the C file). Output: native/nt04-window-<platform>-x64.node.
//   node tools/build-window.mjs [win] [linux] [mac]        (default: all three; cross-compiles from any of them)
// SDL2 itself is loaded at run time: native/SDL2.dll on Windows (zlib licence, native/README-SDL.txt), the system's
// SDL2 elsewhere.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), src = join(root, "src/native/nt04-window.c"), out = join(root, "native");
const want = process.argv.slice(2).length ? process.argv.slice(2) : ["win", "linux", "mac"];
const tmp = join(tmpdir(), `nt04-window-${process.pid}`); mkdirSync(tmp, { recursive: true }); mkdirSync(out, { recursive: true });
const tool = n => { for (const c of [join(root, "tools/llvm/bin", n + (process.platform === "win32" ? ".exe" : "")), n]) if (!spawnSync(c, ["--version"], { stdio: "ignore" }).error) return c; throw new Error(`${n} not found (tools/llvm or the PATH)`); };
const common = ["-O2", "-fno-builtin", "-ffreestanding", "-fno-stack-protector", "-fno-exceptions", "-fno-asynchronous-unwind-tables", "-Wall", "-Wno-unused-function", "-c"];
const clang = tool("clang");
try {
  if (want.includes("win")) {
    const o = join(tmp, "w.o"); execFileSync(clang, ["--target=x86_64-pc-windows-msvc", ...common, "-o", o, src], { stdio: "inherit" });
    writeFileSync(join(tmp, "k32.def"), "LIBRARY kernel32.dll\nEXPORTS\nGetModuleHandleA\nGetProcAddress\n");
    execFileSync(tool("llvm-dlltool"), ["-m", "i386:x86-64", "-d", join(tmp, "k32.def"), "-l", join(tmp, "kernel32.lib")], { stdio: "inherit" });
    execFileSync(tool("lld-link"), ["/dll", "/noentry", "/nodefaultlib", "/machine:x64", `/out:${join(out, "nt04-window-win32-x64.node")}`, o, join(tmp, "kernel32.lib")], { stdio: "inherit" });
    console.log("built native/nt04-window-win32-x64.node");
  }
  if (want.includes("linux")) {
    const o = join(tmp, "l.o"); execFileSync(clang, ["--target=x86_64-linux-gnu", ...common, "-fPIC", "-fvisibility=hidden", "-o", o, src], { stdio: "inherit" });
    execFileSync(clang, ["--target=x86_64-linux-gnu", "-shared", "-nostdlib", "-fuse-ld=lld", "-o", join(out, "nt04-window-linux-x64.node"), o], { stdio: "inherit" });
    console.log("built native/nt04-window-linux-x64.node");
  }
  if (want.includes("mac")) {
    try { const o = join(tmp, "m.o"); execFileSync(clang, ["--target=x86_64-apple-darwin", ...common, "-fPIC", "-fvisibility=hidden", "-o", o, src], { stdio: "inherit" });
      execFileSync(clang, ["--target=x86_64-apple-darwin", "-shared", "-nostdlib", "-fuse-ld=lld", "-undefined", "dynamic_lookup", "-o", join(out, "nt04-window-darwin-x64.node"), o], { stdio: "inherit" });
      console.log("built native/nt04-window-darwin-x64.node"); }
    catch (e) { console.log(`macOS build skipped: ${e.message.split("\n")[0]}`); }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
