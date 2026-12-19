# NT04 Recomp

A static recompilation of **EA SPORTS NASCAR Thunder 2004** (original Xbox) that runs the game on Windows, macOS and
Linux through Node.js in a window of its own (OpenGL, through SDL2), with a browser launcher for setting up rosters, teams, sponsors, tracks, schedules
and careers.

> **You need your own copy of the game.** This repository contains no game files and none of the game's code. The
> game's executable and data come from a disc image (`.iso` / `.xiso`) of a copy you own; the recompiled code is built
> from it on your own computer.

NASCAR Thunder 2004 is a trademark of its owners. This project is not affiliated with or endorsed by Electronic Arts,
NASCAR or Microsoft.

**Discord:** questions, bug reports and development chat on the project's server: https://discord.gg/3ueAUQXHUk

## Playing

1. Download the package for your system from [Releases](../../releases) and extract it anywhere.
   Node.js and the C compiler are included: nothing to install.
2. Start **Launch.bat** (Windows), **Launch.command** (macOS) or **launch.sh** (Linux). The launcher opens in a window of its own (Chrome or Edge in app mode; your default browser if neither is installed).
3. The launcher opens on the **Setup tab**: press **Choose…**, pick your disc image, then press **Set up the game**.
   It copies the game's files out of the image and builds the game for your computer (15–25 minutes, once).
4. **Play tab → Start game.** The game opens in its own window (F11 or Alt+Enter: full screen). Wheels, keys and
   graphics: the **Controls & graphics** link beside the game's status while it runs.

The launcher's **Help** tab covers everything else: controls, graphics options, presets, and all the editors.

## What it adds

- **Roster:** add drivers (portraits, ratings, numbers, paint schemes, pit signs, crew uniforms), take out the
  game's drivers, add or rename teams, add Busch and fill-in drivers.
- **Career:** a configurable silly season covering retirements, folding and returning teams, team prestige and
  contracts, the driver market, Busch call-ups, sponsors changing teams, rookie prospects and ratings that change
  with age.
- **Sponsors:** your own sponsors in the game's sponsor list (Create-A-Car, Sign Sponsors), and paint schemes without
  numbers for career teams.
- **Tracks:** track packs from glTF models, NASCAR Racing 2003 track conversion, an object library, and a schedule
  editor.
- **Presets:** separate set-ups and saves you can switch between.
- **Soundtrack:** add MP3s in the Music tab for playback alongside the in-game soundtrack (up to 100 tracks, each at
  most 20 minutes). The library is shared across presets; restart the game after changes. Custom tracks are always
  included regardless of the game's playlist settings. Click the right stick (R3) to skip a track; if R3 is assigned
  to the leaderboard, it also cycles the visible leaderboard tabs.
- **Achievements:** in-game unlock notifications and a launcher list, kept with each preset's saves. Reach the career
  hub or complete a timed qualifying lap to earn the first two; existing progress is not awarded retroactively.
- **Cheat:** change career money or temporarily make other drivers allies or rivals during a race.
- **Also:** unlock everything, online races, a live leaderboard, steering wheel support, render scale /
  antialiasing / texture filtering, and AI picture upscaling.

## How it works

The game's x86 code is translated to C and compiled to WebAssembly (`src/cpu/recomp.mjs`, using clang). It runs on a
re-implementation of the parts of the Xbox the game needs:

| Area | Files |
|---|---|
| Kernel, threads, file system | `src/game/gamecode.mjs`, `src/xbox/xbox-threads.mjs`, `src/xbox/xbox-fs.mjs` |
| Graphics: Direct3D to WebGL | `src/xbox/d3d-hle.mjs`, `src/xbox/nv2a-vsh.mjs`, `src/render/gl-remote.mjs` |
| Sound: DirectSound to Web Audio | `src/xbox/dsound-hle.mjs`, `src/xbox/audio-mix.mjs` |
| Input | `src/xbox/xinput-hle.mjs` |
| The game's menu engine | `src/game/uis-vm.mjs`, `src/game/uis-render.mjs` |
| CPU fallback when nothing is recompiled | interpreter `src/cpu/x86emu.mjs`, translators `src/cpu/x86-jit.mjs` and `src/cpu/wasm-jit.mjs` |

Setup from a disc image:

- `src/setup/xiso.mjs` reads the XDVDFS image.
- `src/setup/xbe2pe.mjs` turns `default.xbe` into the PE image the code runs from.
- `src/cpu/recomp.mjs` compiles the game code for that exact executable: a native add-on for x86-64
  processors (`recomp-native-<platform>-x64.node`), or `recomp.wasm` on others.

### Project layout

```
launcher.mjs          the launcher (entry point; Launch.bat starts it)
make-release.mjs      builds the download packages
src/
  main.mjs            the game server the launcher starts
  launcher/           the launcher's servers and page scripts (roster, tracks, schedules, career, sponsors, help)
  game/               game logic around the game's code: menu engine, config, career, HUD, paints, database, archives
  xbox/               the Xbox side: file system, threads, input, Direct3D, DirectSound
  cpu/                interpreter, translators, the recompiler and its function lists
  render/             frame streaming, the renderer (play-client.js), software renderer, the tool pages
  native/             the game window: SDL2 / OpenGL add-on (C), WebGL2 on OpenGL, overlays, system-font text
  net/                online races, relay server, UPnP, WebSocket
  tracks/             track packs, glTF, NASCAR Racing 2003 conversion, track physics
  setup/              disc image extractor, XBE converter
tools/                development tools (recompile analysis, archive extractor, screen audit)
tests/                self-tests
python/               picture upscaling scripts
docs/                 reverse-engineering notes (analysis_notes.md) and research tables
```

The game files, saves, presets, roster and built game code go in the project folder next to `launcher.mjs`
(`Data/`, `save/`, `presets/`, `roster/`, the built game code). `.gitignore` keeps them out of the repository.

`docs/analysis_notes.md` is the running record of the reverse engineering: memory layouts, functions, the database,
the bugs found along the way. `docs/research/` holds analysis tables (stages, components, UI natives).

## Developing

You need [Node.js](https://nodejs.org) 22 or newer, and for building the game code, LLVM's clang and lld (any LLVM 18
or newer from llvm.org, or unpacked into `tools/llvm`). There are no npm packages.

```sh
node src/setup/xiso.mjs extract "path/to/NASCAR Thunder 2004.iso" .   # Data/, default.xbe and default.exe here
node src/cpu/recomp.mjs --calls 369 --executed --all --native        # the native game code for this default.exe
node launcher.mjs                                                    # the launcher, at http://localhost:8800
```

Optional: Python 3 with numpy and pillow for picture upscaling (`python/upscale_textures.py`; AI models also need
PyTorch and spandrel).

Self-tests: `node tests/achievements-selftest.mjs`, `node tests/x86-simd-selftest.mjs`, `node tests/uis-vm-selftest.mjs Data` (a few minutes), and
`node tests/nascar-db-selftest.mjs Data [queries.json]`.

### Release packages

```sh
node make-release.mjs                 # release/NT04-Recomp-<date>-<platform>.zip / .tar.gz
```

`make-release.mjs` does the following:

- Collects the files the launcher reaches by following the code from `launcher.mjs`.
- Refuses anything from the game, or built from it.
- Adds the official Node.js build for each platform, checked against nodejs.org's checksums.
- Adds clang and lld from the official [LLVM](https://github.com/llvm/llvm-project/releases) build for each platform
  (with the headers the build includes and LLVM's licence texts), so players install nothing. Unpacking LLVM's
  `.tar.xz` archives needs `tar` (built into Windows 10 and later, macOS and Linux).

Downloads are cached and pinned in `release/cache`. Packages have only the start file and `README.txt` at the top,
with everything else in `app/`.

### Data files in this repository

The recompile's function lists (`src/cpu/recomp-*.json`), `src/cpu/x86_callee_pops.json`,
`src/xbox/kernel_imports.csv` and `src/xbox/xbe_symbols.json` are tables of addresses and names found by analysing the
executable. They contain no code or data from the game.

## Credits

- [Node.js](https://nodejs.org) (MIT), bundled in release packages.
- [LLVM](https://llvm.org) (Apache-2.0 WITH LLVM-exception): clang and lld, bundled in release packages.
- [XbSymbolDatabase](https://github.com/Cxbx-Reloaded/XbSymbolDatabase) (MIT): used to identify the XDK library
  functions (`xbe_symbols.json`).
- [nxdk](https://github.com/XboxDev/nxdk) (CC0-1.0): the Xbox kernel export names (`src/setup/xbe2pe.mjs`).

## Licence

The code in this repository is released under the [MIT Licence](LICENSE). It does not cover NASCAR Thunder 2004 or
any of its files.
