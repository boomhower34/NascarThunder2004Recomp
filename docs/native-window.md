# The game in its own window (graphics plan, step 2)

Goal: the game drawn by a native renderer in the game's own process instead of a browser tab, for smoother frame
pacing and as the base for better graphics. The launcher (rosters, tracks, career tools) stays in the browser.

## Why
- Today the game (Node) records each frame's draws (gl-remote.mjs), packs them (IGL2 messages) and sends them over a
  WebSocket to the page, which replays them with WebGL2 (play-client.js). Big textures are decoded to RGBA on the
  server first. The send, the page's message handling and the browser's own frame scheduling are where the hitches
  come from (logs/hitches.log).
- In the same process the renderer reads the frame directly: no network, no JSON, no tab throttling, vsync from the
  window, and room for renderer features WebGL2 lacks.

## Choices
- **SDL2** for the window, OpenGL context, keyboard, controllers (and later sound): small, zlib licence, every
  platform. Loaded at run time (SDL2.dll shipped beside the game on Windows; the system's SDL2 elsewhere).
- **OpenGL 3.3 core**: the shaders the renderer already builds (vertex programs as GLSL from nv2a-vsh.mjs, the pixel
  combiner shader and its specialised versions from play-client.js) are GLSL ES 3.00 and carry over with a header
  change, so the picture matches the browser's.
- **A Node add-on in C** (src/native/nt04-window.c), built like recomp-native.c: no C library, N-API and libuv's
  uv_dlopen from the Node process, GL entry points from SDL. Our own code only, so releases ship it prebuilt
  (tools/build-window.mjs cross-compiles Windows / Linux / macOS with clang + lld).
- Split: the C side runs the hot path (resources, the per-draw command loop, render targets, UI layer, present);
  the JavaScript side keeps what it already does well and rarely runs (shader source generation, PNG decoding, game
  logic, input mapping, the overlays' layout).

## Milestones
1. **Window** (done): window + GL 3.3 context + events + test picture; builds for all three platforms; checked under
   Linux (Mesa). `node tools/window-test.mjs` checks it on a player's machine.
2. **3D replay**: the IGL2 frame format in C: buffers, textures (incl. paletted expansion, the texpng full-size
   pictures decoded on the Node side), programs from GLSL sources, pixel states, render targets, draws, clears,
   present. Test: the recorded race streams (_to_delete/bench/*-stream.bin) replayed natively, screenshots compared
   with the browser replay of the same stream.
3. **UI layer**: menus / HUD batches (ui messages), fonts, menu videos (frames decoded on the Node side), movies.
4. **In the game**: main.mjs --window: RemoteRenderer's sink hands frames to the add-on in-process; frame pacing on
   vsync; input from SDL (keyboard map, controllers, wheels with the same profiles), rumble; sound through SDL audio
   from the emulator's mixed PCM; the race leaderboard and status overlays drawn in the window.
5. **Launcher**: Play tab "Game window: native / browser", packaging (prebuilt add-on + SDL2.dll in releases).
6. **Graphics upgrades** (each switchable): car reflections, better lighting, shadows, bloom / tone mapping,
   higher precision depth, full-resolution textures everywhere (already through tex-replace.mjs).

Controls for the window (done): the page /controls (launcher link "Controls & graphics for the game window" while it
runs) shows the window's own devices live (window-host pads), sets up wheels / pedals / buttons for them (the same
profiles as the game page, nt04.wheels), sets graphics and volume, and copies the browser view's settings (wheel
profiles matched by USB vendor / product). Changes reach the running page as a "storage" event (play-client listens:
browser tabs share settings the same way).

Text entry: SDL text input is forwarded to the game's keyboard-result native while it is polled by a text-entry screen.
Printable keys are withheld from the virtual-controller mapping during that mode; Backspace and Delete are sent as
editing keys, while navigation and confirmation keys retain their normal game controls.

Overlays in the window (done): the race board (F4 / F6) from the markup play-client writes, laid out and filled by
src/native/window-overlay.mjs with a system TrueType font (src/native/ttf.mjs: Segoe UI / Arial / DejaVu, NT04_FONT),
drawn as a texture after the page's last draw of a frame; the status line on F9.

The game window is the only way to play (2026-11-29): browser play is gone. http://localhost:<port>/ is a page of
links to the tools (controls, drivers, season history, silly season); /replay (capture viewer) still runs the
renderer in the browser. NT04_WINDOW=0 starts the game without a window (tests).

## Drawing thread (2026-12-02)

OpenGL no longer runs on the window's JS thread. webgl-shim.mjs records each WebGL call as a command ([op, args] in an
Int32Array, floats by their bits; buffer / texture / uniform data and strings copied into a byte arena) and hands the
frame to the add-on at the present (or when the buffers fill). nt04-window.c copies the block into a queue and a
thread of its own (SDL_CreateThread, holding the GL context) runs the commands and presents, so the page's code for
the next frame overlaps OpenGL's work on this one. At most two presents wait in the queue; the page waits for room.

- Ops 1..99: the simple calls (tools/gen-gl-shim.py generates gl-shim.inc's decoder cases and gl-ops.mjs for the
  encoder). 100+: objects, strings, data, present (gl-special.inc). 200+: queries.
- Objects get ids from the encoder at once (createBuffer etc. do not wait); the add-on maps id -> GL name.
- Queries (getUniformLocation, link / compile status, logs, getParameter, readPixels) wait for every command before
  them and their answer. They happen when programs are built (and once per program / constant range for C[n]).
- swapInterval and fullscreen are thread-aware (set before the next present; fullscreen waits for the queue).
- F9 timing line: "page" is the JS thread (code + recording calls), "OpenGL thread" the add-on's time on the commands
  (max: the longest frame), "present" the swap, "waited" the page's time waiting for room.
- NT04_GL_THREAD=0 runs the commands on the JS thread at submit (the old timing); macOS defaults to that (presents
  belong to the main thread there). NT04_GL_DEBUG=1 adds the slowest single command each second.
- X11: XInitThreads is called before SDL starts (Xlib from two threads).

Checked on the VM (Xvfb, llvmpipe, 2 cores): the replayed race stream's pictures are byte-identical with the thread on
and off (frames 120 and 252 of sparks-stream.bin); menu / overlays / fullscreen / close work. Timing at scale 2 / MSAA 4:
JS thread 3-4 ms per frame instead of 15 ms (page + OpenGL + present), window 62 fps (the stream's 60) instead of 50-58.
At scale 3 with post effects llvmpipe itself is the limit (~40 ms of OpenGL), so the thread gains little there.
