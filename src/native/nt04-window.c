/* nt04-window.c — the game's own window: a Node add-on that opens a native window (SDL2) with an OpenGL 3.3 context
 * in the game's process, so the renderer draws there instead of in a browser tab (docs/native-window.md: step 2 of
 * the graphics plan).
 *
 * Milestone 1 (this file so far): the window, the GL context, events and a test picture.
 *   open(width, height, title, sdlDir) -> true | text   create the window and the context (vsync on); SDL2 from sdlDir first
 *   poll() -> [ [type, a, b], ... ]                    events since the last call: 1 quit, 2 key down (scancode),
 *                                                       3 key up, 4 resized (w, h), 5 pad button (port<<8|button, 1/0),
 *                                                       6 pad axis (port<<8|axis, value -32768..32767)
 *   clear(r, g, b) / present()                          fill and show (test picture)
 *   swapInterval(n)                                     1 vsync, 0 off, -1 adaptive (returns SDL's result)
 *   gl                                                   the WebGL2 calls for webgl-shim.mjs (gl-shim.inc, gl-special.inc)
 *   readPixels() -> Uint8Array (RGBA, bottom row first) the back buffer (tests)
 *   size() -> [w, h]                                    the drawable size in pixels
 *   close()
 * Next milestones replay the renderer's frames (gl-remote.mjs IGL2 messages) here, then sound and input.
 *
 * No C library and no SDL / GL import libraries: N-API and libuv's uv_dlopen / uv_dlsym come from the Node process
 * (as recomp-native.c), SDL2 is loaded at run time (SDL2.dll beside the game on Windows, libSDL2-2.0.so.0 /
 * libSDL2-2.0.0.dylib from the system elsewhere), OpenGL functions through SDL_GL_GetProcAddress. The add-on is our
 * own code (no game code in it), so releases can ship it prebuilt.
 */
#include <stdint.h>
#include <stddef.h>

typedef struct napi_env__ *napi_env;
typedef struct napi_value__ *napi_value;
typedef struct napi_callback_info__ *napi_callback_info;
typedef int napi_status;
typedef napi_value (*napi_callback)(napi_env, napi_callback_info);

#define NAPI_LIST(X) \
  X(napi_get_cb_info, (napi_env, napi_callback_info, size_t*, napi_value*, napi_value*, void**)) \
  X(napi_create_function, (napi_env, const char*, size_t, napi_callback, void*, napi_value*)) \
  X(napi_set_named_property, (napi_env, napi_value, const char*, napi_value)) \
  X(napi_get_value_int32, (napi_env, napi_value, int32_t*)) \
  X(napi_get_value_double, (napi_env, napi_value, double*)) \
  X(napi_get_value_string_utf8, (napi_env, napi_value, char*, size_t, size_t*)) \
  X(napi_create_int32, (napi_env, int32_t, napi_value*)) \
  X(napi_create_array_with_length, (napi_env, size_t, napi_value*)) \
  X(napi_set_element, (napi_env, napi_value, uint32_t, napi_value)) \
  X(napi_create_string_utf8, (napi_env, const char*, size_t, napi_value*)) \
  X(napi_get_boolean, (napi_env, _Bool, napi_value*)) \
  X(napi_get_undefined, (napi_env, napi_value*)) \
  X(napi_create_arraybuffer, (napi_env, size_t, void**, napi_value*)) \
  X(napi_create_typedarray, (napi_env, int, size_t, napi_value, size_t, napi_value*)) \
  X(napi_is_typedarray, (napi_env, napi_value, _Bool*)) \
  X(napi_get_typedarray_info, (napi_env, napi_value, int*, size_t*, void**, napi_value*, size_t*)) \
  X(napi_create_double, (napi_env, double, napi_value*))
#define UV_LIST(X) \
  X(uv_dlopen, (const char*, void*)) \
  X(uv_dlsym, (void*, const char*, void**))

#ifdef _WIN32
#define DECL(n, args) static int (*n) args;
NAPI_LIST(DECL)
UV_LIST(DECL)
__declspec(dllimport) void *__stdcall GetModuleHandleA(const char*);
__declspec(dllimport) void *__stdcall GetProcAddress(void*, const char*);
static void *hostSym(const char *n) { void *h = GetModuleHandleA(0), *f = h ? GetProcAddress(h, n) : 0; if (!f) { void *h2 = GetModuleHandleA("node.dll"); if (h2) f = GetProcAddress(h2, n); } return f; }
static int resolveHost(void) {
#define RES(n, args) n = (int (*) args)hostSym(#n); if (!n) return 0;
  NAPI_LIST(RES) UV_LIST(RES)
  return 1; }
#define EXPORT __declspec(dllexport)
int _fltused = 0;
#else
#define DECL(n, args) extern int n args;
NAPI_LIST(DECL)
UV_LIST(DECL)
static int resolveHost(void) { return 1; }
#define EXPORT __attribute__((visibility("default")))
#endif

#if defined(__clang__)
#pragma clang optimize off
#endif
void *memcpy(void *d, const void *s, size_t n) { uint8_t *a = d; const uint8_t *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t n) { uint8_t *a = d; while (n--) *a++ = (uint8_t)c; return d; }
#if defined(__clang__)
#pragma clang optimize on
#endif

/* ------------------------------------------------------------------ SDL2 (the few calls used, loaded at run time) */
typedef struct { uint32_t type; uint8_t pad[52]; } SDL_Event;          /* 56 bytes; fields read by offset below */
#define SDL_LIST(X) \
  X(int, SDL_Init, (uint32_t)) \
  X(void, SDL_Quit, (void)) \
  X(const char*, SDL_GetError, (void)) \
  X(int, SDL_GL_SetAttribute, (int, int)) \
  X(void*, SDL_CreateWindow, (const char*, int, int, int, int, uint32_t)) \
  X(void, SDL_DestroyWindow, (void*)) \
  X(void*, SDL_GL_CreateContext, (void*)) \
  X(void, SDL_GL_DeleteContext, (void*)) \
  X(int, SDL_GL_MakeCurrent, (void*, void*)) \
  X(int, SDL_GL_SetSwapInterval, (int)) \
  X(void, SDL_GL_SwapWindow, (void*)) \
  X(void*, SDL_GL_GetProcAddress, (const char*)) \
  X(void, SDL_GL_GetDrawableSize, (void*, int*, int*)) \
  X(int, SDL_PollEvent, (SDL_Event*)) \
  X(int, SDL_NumJoysticks, (void)) \
  X(int, SDL_IsGameController, (int)) \
  X(void*, SDL_GameControllerOpen, (int)) \
  X(void, SDL_GameControllerClose, (void*)) \
  X(void*, SDL_GameControllerGetJoystick, (void*)) \
  X(uint8_t, SDL_GameControllerGetButton, (void*, int)) \
  X(int16_t, SDL_GameControllerGetAxis, (void*, int)) \
  X(int, SDL_GameControllerRumble, (void*, uint16_t, uint16_t, uint32_t)) \
  X(void*, SDL_JoystickOpen, (int)) \
  X(void, SDL_JoystickClose, (void*)) \
  X(int32_t, SDL_JoystickInstanceID, (void*)) \
  X(const char*, SDL_JoystickName, (void*)) \
  X(uint16_t, SDL_JoystickGetVendor, (void*)) \
  X(uint16_t, SDL_JoystickGetProduct, (void*)) \
  X(int, SDL_JoystickNumAxes, (void*)) \
  X(int, SDL_JoystickNumButtons, (void*)) \
  X(int, SDL_JoystickNumHats, (void*)) \
  X(int16_t, SDL_JoystickGetAxis, (void*, int)) \
  X(uint8_t, SDL_JoystickGetButton, (void*, int)) \
  X(uint8_t, SDL_JoystickGetHat, (void*, int)) \
  X(int, SDL_JoystickRumble, (void*, uint16_t, uint16_t, uint32_t)) \
  X(int, SDL_InitSubSystem, (uint32_t)) \
  X(uint32_t, SDL_OpenAudioDevice, (const char*, int, const void*, void*, int)) \
  X(void, SDL_PauseAudioDevice, (uint32_t, int)) \
  X(int, SDL_QueueAudio, (uint32_t, const void*, uint32_t)) \
  X(uint32_t, SDL_GetQueuedAudioSize, (uint32_t)) \
  X(void, SDL_ClearQueuedAudio, (uint32_t)) \
  X(void, SDL_ShowWindow, (void*)) \
  X(void, SDL_HideWindow, (void*)) \
  X(void, SDL_RaiseWindow, (void*)) \
  X(int, SDL_SetWindowFullscreen, (void*, uint32_t)) \
  X(uint32_t, SDL_GetWindowFlags, (void*)) \
  X(void, SDL_RestoreWindow, (void*)) \
  X(void, SDL_GetWindowSize, (void*, int*, int*)) \
  X(void, SDL_SetWindowSize, (void*, int, int)) \
  X(void, SDL_SetWindowPosition, (void*, int, int)) \
  X(int, SDL_GetWindowDisplayIndex, (void*)) \
  X(int, SDL_GetDisplayUsableBounds, (int, int*)) \
  X(int, SDL_ShowCursor, (int)) \
  X(void*, SDL_CreateThread, (int (*)(void*), const char*, void*, void*, void*)) \
  X(void, SDL_WaitThread, (void*, int*)) \
  X(void*, SDL_CreateMutex, (void)) \
  X(int, SDL_LockMutex, (void*)) \
  X(int, SDL_UnlockMutex, (void*)) \
  X(void*, SDL_CreateCond, (void)) \
  X(int, SDL_CondWait, (void*, void*)) \
  X(int, SDL_CondBroadcast, (void*)) \
  X(void*, SDL_malloc, (size_t)) \
  X(void*, SDL_realloc, (void*, size_t)) \
  X(void, SDL_free, (void*)) \
  X(void*, SDL_memcpy, (void*, const void*, size_t)) \
  X(uint64_t, SDL_GetPerformanceCounter, (void)) \
  X(uint64_t, SDL_GetPerformanceFrequency, (void))
#define SDLDECL(r, n, a) static r (*n) a;
SDL_LIST(SDLDECL)
static uint8_t sdlLib[64];
static const char *loadSdl(const char *dir) {
#ifdef _WIN32
  static const char *names[] = { "SDL2.dll", 0 };
#elif defined(__APPLE__)
  static const char *names[] = { "libSDL2-2.0.0.dylib", "libSDL2.dylib", 0 };
#else
  static const char *names[] = { "libSDL2-2.0.so.0", "libSDL2.so", 0 };
#endif
  int ok = 0;
  if (dir && *dir) { char p[1024]; size_t k = 0; for (const char *q = dir; *q && k < 900; q++) p[k++] = *q; p[k++] = '/';   /* the folder given first */
    for (const char *q = names[0]; *q; q++) p[k++] = *q; p[k] = 0; ok = uv_dlopen(p, sdlLib) == 0; }
  for (int i = 0; names[i] && !ok; i++) ok = uv_dlopen(names[i], sdlLib) == 0;
  if (!ok) return "SDL2 was not found (SDL2.dll beside the game on Windows, the SDL2 package elsewhere)";
#define SDLRES(r, n, a) if (uv_dlsym(sdlLib, #n, (void**)&n) != 0) return "SDL2 is missing " #n;
  SDL_LIST(SDLRES)
  return 0; }

/* ------------------------------------------------------------------ OpenGL (core 3.3 entry points used so far) */
typedef unsigned int GLenum, GLuint, GLbitfield; typedef int GLint, GLsizei; typedef float GLfloat;
#define GL_COLOR_BUFFER_BIT 0x4000
#define GL_DEPTH_BUFFER_BIT 0x0100
#define GL_STENCIL_BUFFER_BIT 0x0400
#define GL_RGBA 0x1908
#define GL_UNSIGNED_BYTE 0x1401
#define GL_VERSION 0x1F02
#define GL_RENDERER 0x1F01
#define GL_LIST(X) \
  X(void, glReadPixels, (GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, void*)) \
  X(const uint8_t*, glGetString, (GLenum))
#define GLDECL(r, n, a) static r (*n) a;
GL_LIST(GLDECL)
static void *win, *ctx; static int W, H, open_ = 0;
/* the WebGL2 calls of the renderer (play-client.js, run in Node by src/native/window-host.mjs through webgl-shim.mjs),
 * as commands: the encoder (webgl-shim.mjs) fills an Int32Array and a byte arena, submit() hands them over */
#include "gl-shim.inc"
#include "gl-special.inc"

/* ------------------------------------------------------------------ controllers and wheels
 * Up to 8 devices, in the order they came: a game controller (SDL's mapping: Xbox-style layout) or any other joystick
 * (wheels, pedals: raw axes, buttons, hats). window-host.mjs turns them into the page's navigator.getGamepads(). */
typedef struct { void *gc, *js; int32_t inst; } Pad;
static Pad pads[8];
static void padAdd(int index) {
  void *gc = SDL_IsGameController(index) ? SDL_GameControllerOpen(index) : 0, *js = gc ? SDL_GameControllerGetJoystick(gc) : SDL_JoystickOpen(index);
  if (!js) return; int32_t inst = SDL_JoystickInstanceID(js);
  for (int k = 0; k < 8; k++) if (pads[k].js && pads[k].inst == inst) return;           /* (already open: the startup scan and its event) */
  for (int k = 0; k < 8; k++) if (!pads[k].js) { pads[k].gc = gc; pads[k].js = js; pads[k].inst = inst; return; }
  if (gc) SDL_GameControllerClose(gc); else SDL_JoystickClose(js); }
static void padRemove(int32_t inst) {
  for (int k = 0; k < 8; k++) if (pads[k].js && pads[k].inst == inst) { if (pads[k].gc) SDL_GameControllerClose(pads[k].gc); else SDL_JoystickClose(pads[k].js); pads[k].gc = pads[k].js = 0; } }
/* ------------------------------------------------------------------ sound: the game's mixed 16-bit stereo, queued */
static uint32_t audioDev = 0; static int audioRate = 0, audioWait = 0;   /* (audioWait: calls to skip after a failed open) */
/* ------------------------------------------------------------------ the window */
static const char *openWindow(int w, int h, const char *title, const char *dir) {
  const char *e = loadSdl(dir); if (e) return e;
#if !defined(_WIN32) && !defined(__APPLE__)
  { static uint8_t x11[64]; void (*xit)(void) = 0;   /* (X11: Xlib calls from the drawing thread and this one: threads on first) */
    if (uv_dlopen("libX11.so.6", x11) == 0 && uv_dlsym(x11, "XInitThreads", (void**)&xit) == 0 && xit) xit(); }
#endif
  if (SDL_Init(0x20 | 0x200 | 0x2000) != 0) return SDL_GetError();      /* video | joystick | game controller */
  SDL_GL_SetAttribute(17, 3); SDL_GL_SetAttribute(18, 3); SDL_GL_SetAttribute(21, 1);   /* 3.3 core */
  SDL_GL_SetAttribute(5, 1); SDL_GL_SetAttribute(6, 24); SDL_GL_SetAttribute(7, 8);      /* double buffer, depth 24, stencil 8 */
  win = SDL_CreateWindow(title, 0x2FFF0000, 0x2FFF0000, w, h, 0x2 | 0x4 | 0x20 | 0x2000);  /* opengl | shown | resizable | high dpi */
  if (!win) return SDL_GetError();
  /* a process started hidden (Windows: a parent's windowsHide) has its first show turned into a hide: show again */
  SDL_HideWindow(win); SDL_ShowWindow(win); SDL_RaiseWindow(win);
  ctx = SDL_GL_CreateContext(win); if (!ctx) return SDL_GetError();
  SDL_GL_MakeCurrent(win, ctx); SDL_GL_SetSwapInterval(1);
#define GLRES(r, n, a) n = (r (*) a)SDL_GL_GetProcAddress(#n); if (!n) return "OpenGL is missing " #n;
  GL_LIST(GLRES) GL_SIMPLE(GLRES) GL_SPECIAL(GLRES)
  for (int i = 0; i < SDL_NumJoysticks(); i++) padAdd(i);
  SDL_GL_GetDrawableSize(win, &W, &H); open_ = 1;
  return 0; }

/* ------------------------------------------------------------------ the drawing thread
 * thread(1) hands the GL context to a thread of its own: submit() copies a block of commands (a frame, or part of
 * one) into a queue and returns, the thread runs them and presents, so the page's code for the next frame runs
 * while OpenGL works on this one. At most two presents wait in the queue (the caller waits for room). A query
 * waits for everything before it and its answer. Without the thread, submit() and query() run the commands here. */
typedef struct Block { struct Block *next; int32_t n, presents; uint32_t bytes; uint64_t seq; int32_t *cmd; uint8_t *arena; } Block;
static void *thr, *mx, *cv; static volatile int threaded = 0, quit = 0, busy = 0;
static Block *qhead, *qtail; static int qframes = 0; static uint64_t qbytes = 0, subSeq = 0, doneSeq = 0;
static double tExec, tWait, tMax; static int nFrames = 0;   /* (ticks: the thread's time on the commands, the caller's waits) */
static uint64_t perfNow(void) { return SDL_GetPerformanceCounter(); }
static int renderMain(void *u) {
  SDL_GL_MakeCurrent(win, ctx);
  SDL_LockMutex(mx);
  for (;;) {
    while (!qhead && !quit) SDL_CondWait(cv, mx);
    if (!qhead) break;
    Block *b = qhead; qhead = b->next; if (!qhead) qtail = 0; busy = 1;
    SDL_UnlockMutex(mx);
    uint64_t t0 = perfNow(); double s0 = swapT;
    exec(b->cmd, b->cmd + b->n, b->arena);
    double d = (double)(perfNow() - t0) - (swapT - s0);
    SDL_LockMutex(mx);
    tExec += d; if (b->presents) { nFrames += b->presents; if (d > tMax) tMax = d; }
    qframes -= b->presents; qbytes -= b->bytes; doneSeq = b->seq; busy = 0;
    SDL_CondBroadcast(cv);
    SDL_UnlockMutex(mx); SDL_free(b); SDL_LockMutex(mx);
  }
  SDL_UnlockMutex(mx);
  SDL_GL_MakeCurrent(win, 0);
  return 0; }
static const char *startThread(void) {
  if (threaded) return 0;
  if (!mx) mx = SDL_CreateMutex(); if (!cv) cv = SDL_CreateCond(); if (!mx || !cv) return SDL_GetError();
  SDL_GL_MakeCurrent(win, 0); quit = 0;
  thr = SDL_CreateThread(renderMain, "nt04-gl", 0, 0, 0);
  if (!thr) { SDL_GL_MakeCurrent(win, ctx); return SDL_GetError(); }
  threaded = 1; return 0; }
static void stopThread(void) {
  if (!threaded) return;
  SDL_LockMutex(mx); quit = 1; SDL_CondBroadcast(cv); SDL_UnlockMutex(mx);
  SDL_WaitThread(thr, 0); thr = 0; threaded = 0; SDL_GL_MakeCurrent(win, ctx); }
/* hand over n commands and their arena bytes; returns the sequence number to wait for (0: ran here) */
static uint64_t submit(const int32_t *cmd, int32_t n, const uint8_t *arena, uint32_t bytes, int presents) {
  if (!threaded) { uint64_t t0 = perfNow(); double s0 = swapT; exec(cmd, cmd + n, arena); double d = (double)(perfNow() - t0) - (swapT - s0);
    tExec += d; if (presents) { nFrames += presents; if (d > tMax) tMax = d; } return 0; }
  Block *b = SDL_malloc(sizeof(Block) + (size_t)n * 4 + bytes + 16); if (!b) return 0;
  b->next = 0; b->n = n; b->presents = presents; b->bytes = bytes + (uint32_t)n * 4; b->cmd = (int32_t*)(b + 1); b->arena = (uint8_t*)(b->cmd + n) + 0;
  b->arena = (uint8_t*)(((uintptr_t)b->arena + 15) & ~(uintptr_t)15);
  if (n) SDL_memcpy(b->cmd, cmd, (size_t)n * 4); if (bytes) SDL_memcpy(b->arena, arena, bytes);
  uint64_t t0 = perfNow();
  SDL_LockMutex(mx);
  while ((presents && qframes >= 2) || qbytes > ((uint64_t)768 << 20)) SDL_CondWait(cv, mx);
  b->seq = ++subSeq; qframes += presents; qbytes += b->bytes;
  if (qtail) qtail->next = b; else qhead = b; qtail = b;
  SDL_CondBroadcast(cv);
  SDL_UnlockMutex(mx);
  tWait += (double)(perfNow() - t0);
  return b->seq; }
static void waitFor(uint64_t seq) {
  if (!threaded || !seq) return; uint64_t t0 = perfNow();
  SDL_LockMutex(mx); while (doneSeq < seq) SDL_CondWait(cv, mx); SDL_UnlockMutex(mx); tWait += (double)(perfNow() - t0); }
static void waitIdle(void) {
  if (!threaded) return;
  SDL_LockMutex(mx); while (qhead || busy) SDL_CondWait(cv, mx); SDL_UnlockMutex(mx); }

/* ------------------------------------------------------------------ N-API */
static napi_value I32(napi_env env, int v) { napi_value x; napi_create_int32(env, v, &x); return x; }
static napi_value args(napi_env env, napi_callback_info info, size_t *n, napi_value *v) { napi_get_cb_info(env, info, n, v, 0, 0); return 0; }
static int argI(napi_env env, napi_value v, int d) { int32_t x = d; if (v) napi_get_value_int32(env, v, &x); return x; }
static double argD(napi_env env, napi_value v, double d) { double x = d; if (v) napi_get_value_double(env, v, &x); return x; }
static napi_value S_(napi_env env, const char *s, int n) { napi_value r; napi_create_string_utf8(env, s, n < 0 ? (size_t)-1 : (size_t)n, &r); return r; }
/* a typed array's bytes (null / undefined / a number: none) */
static const void *data(napi_env env, napi_value v, size_t *bytes) {
  _Bool ta = 0; *bytes = 0; if (!v || napi_is_typedarray(env, v, &ta) != 0 || !ta) return 0;
  int type; size_t len, off; void *p; napi_value ab; napi_get_typedarray_info(env, v, &type, &len, &p, &ab, &off);
  static const int sz[] = { 1, 1, 1, 2, 2, 4, 4, 4, 8, 8, 8 }; *bytes = len * (type >= 0 && type < 11 ? sz[type] : 1); return p; }
static napi_value D_(napi_env env, double x) { napi_value r; napi_create_double(env, x, &r); return r; }
/* submit(Int32Array commands, count, Uint8Array arena, bytes, presents) -> undefined */
static napi_value n_submit(napi_env env, napi_callback_info info) {
  size_t n = 5; napi_value v[5] = { 0 }; args(env, info, &n, v); napi_value u; napi_get_undefined(env, &u); if (!open_) return u;
  size_t cb, ab; const int32_t *c = data(env, v[0], &cb); const uint8_t *a = data(env, v[2], &ab); int32_t k = argI(env, v[1], 0); int32_t nb = argI(env, v[3], 0);
  if (!c || k < 0 || (size_t)k * 4 > cb || nb < 0 || (size_t)nb > ab) return u;
  submit(c, k, a, (uint32_t)nb, argI(env, v[4], 0)); return u; }
/* query(Int32Array commands, count, Uint8Array arena, bytes) -> the answer of its last command (a number, a string,
 * [name, size, type], or the window's pixels as a Uint8Array, RGBA, bottom row first) */
static napi_value n_query(napi_env env, napi_callback_info info) {
  size_t n = 4; napi_value v[4] = { 0 }; args(env, info, &n, v); napi_value u; napi_get_undefined(env, &u); if (!open_) return u;
  size_t cb, ab; const int32_t *c = data(env, v[0], &cb); const uint8_t *a = data(env, v[2], &ab); int32_t k = argI(env, v[1], 0); int32_t nb = argI(env, v[3], 0);
  if (!c || k < 1 || (size_t)k * 4 > cb || nb < 0 || (size_t)nb > ab) return u;
  Q.type = 0; waitFor(submit(c, k, a, (uint32_t)nb, 0));
  switch (Q.type) {
    case 1: return I32(env, Q.i);
    case 2: return D_(env, Q.f);
    case 3: return S_(env, sbuf, Q.len);
    case 4: { napi_value r; napi_create_array_with_length(env, 3, &r); napi_set_element(env, r, 0, S_(env, sbuf, Q.len)); napi_set_element(env, r, 1, I32(env, Q.size)); napi_set_element(env, r, 2, I32(env, (int)Q.utype)); return r; }
    case 5: { if (!Q.px) return u; void *d; napi_value buf, ta; size_t bytes = (size_t)Q.pw * Q.ph * 4; napi_create_arraybuffer(env, bytes, &d, &buf);
      SDL_memcpy(d, Q.px, bytes); SDL_free(Q.px); Q.px = 0; napi_create_typedarray(env, 1 /* uint8 */, bytes, buf, 0, &ta); return ta; }
  }
  return u; }
/* thread(on) -> true | text: the drawing thread on (or off) */
static napi_value n_thread(napi_env env, napi_callback_info info) {
  size_t n = 1; napi_value v[1] = { 0 }; args(env, info, &n, v); napi_value r; if (!open_) { napi_get_boolean(env, 0, &r); return r; }
  const char *e = 0; if (argI(env, v[0], 1)) e = startThread(); else stopThread();
  if (e) napi_create_string_utf8(env, e, (size_t)-1, &r); else napi_get_boolean(env, 1, &r); return r; }
/* debug(on): stats() also gives the slowest single command since the last call: [..., op, ms] (tests) */
static napi_value n_debug(napi_env env, napi_callback_info info) { size_t n = 1; napi_value v[1] = { 0 }; args(env, info, &n, v); dbg = argI(env, v[0], 1); return 0; }
/* stats() -> [presents, ms on the commands, ms presenting, ms the caller waited, the longest frame's ms, threaded]
 * since the last call */
static napi_value n_stats(napi_env env, napi_callback_info info) {
  double f = 1000.0 / (double)SDL_GetPerformanceFrequency(); napi_value r; napi_create_array_with_length(env, 6, &r);
  if (mx && threaded) SDL_LockMutex(mx);
  napi_set_element(env, r, 0, I32(env, nFrames)); napi_set_element(env, r, 1, D_(env, tExec * f)); static double swap0; double sw = swapT; napi_set_element(env, r, 2, D_(env, (sw - swap0) * f)); swap0 = sw;   /* (swapT is the drawing thread's own) */
  napi_set_element(env, r, 3, D_(env, tWait * f)); napi_set_element(env, r, 4, D_(env, tMax * f)); napi_set_element(env, r, 5, I32(env, threaded));
  if (dbg) { napi_set_element(env, r, 6, I32(env, dbgOp)); napi_set_element(env, r, 7, D_(env, dbgT * f)); dbgT = 0; }
  nFrames = 0; tExec = tWait = tMax = 0;
  if (mx && threaded) SDL_UnlockMutex(mx);
  return r; }

static napi_value n_open(napi_env env, napi_callback_info info) {
  size_t n = 4; napi_value v[4] = { 0, 0, 0, 0 }; args(env, info, &n, v);
  char title[128] = "NASCAR Thunder 2004", dir[920] = ""; size_t len = 0; if (n > 2 && v[2]) napi_get_value_string_utf8(env, v[2], title, sizeof title, &len);
  if (n > 3 && v[3]) napi_get_value_string_utf8(env, v[3], dir, sizeof dir, &len);
  const char *e = open_ ? 0 : openWindow(argI(env, n > 0 ? v[0] : 0, 1280), argI(env, n > 1 ? v[1] : 0, 960), title, dir);
  napi_value r; if (e) napi_create_string_utf8(env, e, (size_t)-1, &r); else napi_get_boolean(env, 1, &r); return r; }
static napi_value n_poll(napi_env env, napi_callback_info info) {
  napi_value arr; napi_create_array_with_length(env, 0, &arr); uint32_t k = 0; if (!open_) return arr;
  SDL_Event ev;
  while (SDL_PollEvent(&ev)) {
    int t = 0, a = 0, b = 0; const uint8_t *p = (const uint8_t*)&ev;
    switch (ev.type) {
      case 0x100: t = 1; break;                                                        /* SDL_QUIT */
      case 0x200: if (p[12] == 6 || p[12] == 5) { SDL_GL_GetDrawableSize(win, &W, &H); t = 4; a = W; b = H; } break;   /* window resized / size changed */
      case 0x300: case 0x301: if (p[13]) break; t = ev.type == 0x300 ? 2 : 3; a = *(const int32_t*)(p + 16); break;   /* key (not repeats): scancode */
      case 0x651: case 0x652: t = 5; a = (*(const int32_t*)(p + 8) << 8) | p[12]; b = ev.type == 0x651; break;        /* controller button */
      case 0x650: t = 6; a = (*(const int32_t*)(p + 8) << 8) | p[12]; b = *(const int16_t*)(p + 16); break;              /* controller axis */
      case 0x605: padAdd(*(const int32_t*)(p + 8)); break;                                                            /* joystick added (device index) */
      case 0x606: padRemove(*(const int32_t*)(p + 8)); break;                                                         /* joystick removed (instance) */
    }
    if (!t) continue;
    napi_value e; napi_create_array_with_length(env, 3, &e); napi_set_element(env, e, 0, I32(env, t)); napi_set_element(env, e, 1, I32(env, a)); napi_set_element(env, e, 2, I32(env, b));
    napi_set_element(env, arr, k++, e);
  }
  return arr; }
static napi_value n_clear(napi_env env, napi_callback_info info) {
  size_t n = 3; napi_value v[3] = { 0, 0, 0 }; args(env, info, &n, v); napi_value u; napi_get_undefined(env, &u); if (!open_ || threaded) return u;
  glViewport(0, 0, W, H); glClearColor((float)argD(env, v[0], 0), (float)argD(env, v[1], 0), (float)argD(env, v[2], 0), 1.0f);
  glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT | GL_STENCIL_BUFFER_BIT); return u; }
/* (with the drawing thread: set before its next present) */
static napi_value n_swapInterval(napi_env env, napi_callback_info info) { size_t n = 1; napi_value v[1] = { 0 }; args(env, info, &n, v); int k = argI(env, v[0], 1);
  if (open_ && threaded) { swapReq = k; return I32(env, 0); } return I32(env, open_ ? SDL_GL_SetSwapInterval(k) : -1); }
static napi_value n_present(napi_env env, napi_callback_info info) { napi_value u; napi_get_undefined(env, &u); if (open_) { int32_t c = 112; submit(&c, 1, 0, 0, 1); } return u; }
static napi_value n_size(napi_env env, napi_callback_info info) {
  napi_value a; napi_create_array_with_length(env, 2, &a); napi_set_element(env, a, 0, I32(env, W)); napi_set_element(env, a, 1, I32(env, H)); return a; }
static napi_value n_read(napi_env env, napi_callback_info info) {
  napi_value u; napi_get_undefined(env, &u); if (!open_) return u;
  int32_t c = 208; Q.type = 0; waitFor(submit(&c, 1, 0, 0, 0)); if (Q.type != 5 || !Q.px) return u;
  void *d; napi_value ab, ta; size_t bytes = (size_t)Q.pw * Q.ph * 4; napi_create_arraybuffer(env, bytes, &d, &ab);
  SDL_memcpy(d, Q.px, bytes); SDL_free(Q.px); Q.px = 0; napi_create_typedarray(env, 1 /* uint8 */, bytes, ab, 0, &ta); return ta; }
static napi_value n_info(napi_env env, napi_callback_info info) {
  napi_value s; const char *v = open_ && !threaded ? (const char*)glGetString(GL_VERSION) : "", *r = open_ && !threaded ? (const char*)glGetString(GL_RENDERER) : "";
  char buf[256]; size_t k = 0; for (const char *q = v; q && *q && k < 120; q++) buf[k++] = *q; buf[k++] = ' '; buf[k++] = '|'; buf[k++] = ' '; for (const char *q = r; q && *q && k < 250; q++) buf[k++] = *q;
  napi_create_string_utf8(env, buf, k, &s); return s; }
/* pads() -> [[slot, controller 0/1, name, vendor, product, axes[], buttons[], hats[]], ...]: controllers in SDL's
 * layout (axes LX LY RX RY LT RT -32768..32767, buttons A B X Y Back Guide Start LS RS LB RB Up Down Left Right) */
static napi_value arrI(napi_env env, const int *v, int n) { napi_value a; napi_create_array_with_length(env, (size_t)n, &a); for (int i = 0; i < n; i++) napi_set_element(env, a, (uint32_t)i, I32(env, v[i])); return a; }
static napi_value n_pads(napi_env env, napi_callback_info info) {
  napi_value out; napi_create_array_with_length(env, 0, &out); uint32_t k = 0; if (!open_) return out;
  for (int s = 0; s < 8; s++) { Pad *p = &pads[s]; if (!p->js) continue;
    int ax[16], bt[32], ht[4], na, nb, nh = 0;
    if (p->gc) { na = 6; nb = 15; for (int i = 0; i < na; i++) ax[i] = SDL_GameControllerGetAxis(p->gc, i); for (int i = 0; i < nb; i++) bt[i] = SDL_GameControllerGetButton(p->gc, i); }
    else { na = SDL_JoystickNumAxes(p->js); nb = SDL_JoystickNumButtons(p->js); nh = SDL_JoystickNumHats(p->js); if (na > 16) na = 16; if (nb > 32) nb = 32; if (nh > 4) nh = 4;
      for (int i = 0; i < na; i++) ax[i] = SDL_JoystickGetAxis(p->js, i); for (int i = 0; i < nb; i++) bt[i] = SDL_JoystickGetButton(p->js, i); for (int i = 0; i < nh; i++) ht[i] = SDL_JoystickGetHat(p->js, i); }
    napi_value e; napi_create_array_with_length(env, 8, &e); const char *nm = SDL_JoystickName(p->js);
    napi_set_element(env, e, 0, I32(env, s)); napi_set_element(env, e, 1, I32(env, p->gc ? 1 : 0)); napi_set_element(env, e, 2, S_(env, nm ? nm : "controller", -1));
    napi_set_element(env, e, 3, I32(env, SDL_JoystickGetVendor(p->js))); napi_set_element(env, e, 4, I32(env, SDL_JoystickGetProduct(p->js)));
    napi_set_element(env, e, 5, arrI(env, ax, na)); napi_set_element(env, e, 6, arrI(env, bt, nb)); napi_set_element(env, e, 7, arrI(env, ht, nh));
    napi_set_element(env, out, k++, e); }
  return out; }
/* rumble(slot, strong 0..65535, weak 0..65535, ms) */
static napi_value n_rumble(napi_env env, napi_callback_info info) {
  size_t n = 4; napi_value v[4] = { 0 }; args(env, info, &n, v); int s = argI(env, v[0], -1); if (!open_ || s < 0 || s > 7 || !pads[s].js) return 0;
  uint16_t lo = (uint16_t)argI(env, v[1], 0), hi = (uint16_t)argI(env, v[2], 0); uint32_t ms = (uint32_t)argI(env, v[3], 250);
  if (pads[s].gc) SDL_GameControllerRumble(pads[s].gc, lo, hi, ms); else SDL_JoystickRumble(pads[s].js, lo, hi, ms); return 0; }
/* audio(rate, Int16Array stereo, volume 0..1, maxQueuedMs) -> queued ms: plays the game's sound; a queue past the
 * limit (the game ran ahead) drops this block so the sound does not lag behind the picture */
static napi_value n_audio(napi_env env, napi_callback_info info) {
  size_t n = 4; napi_value v[4] = { 0 }; args(env, info, &n, v); if (!open_) return I32(env, -1);
  int rate = argI(env, v[0], 48000);
  if (audioWait > 0) { audioWait--; return I32(env, -1); }
  if (!audioDev || rate != audioRate) {
    if (audioDev) { SDL_ClearQueuedAudio(audioDev); SDL_PauseAudioDevice(audioDev, 1); }
    SDL_InitSubSystem(0x10);
    struct { int freq; uint16_t format; uint8_t channels, silence; uint16_t samples, padding; uint32_t size; void *cb, *ud; } want = { rate, 0x8010, 2, 0, 1024, 0, 0, 0, 0 }, have;
    audioDev = SDL_OpenAudioDevice(0, 0, &want, &have, 0); audioRate = rate; if (!audioDev) { audioWait = 600; return I32(env, -1); }
    SDL_PauseAudioDevice(audioDev, 0); }
  size_t bytes; const int16_t *pcm = data(env, v[1], &bytes); double vol = argD(env, v[2], 1.0); int maxMs = argI(env, v[3], 150);
  uint32_t q = SDL_GetQueuedAudioSize(audioDev), qms = (uint32_t)((uint64_t)q * 1000 / ((uint64_t)rate * 4));
  if (pcm && bytes && (int)qms < maxMs) {
    static int16_t buf[1 << 16]; size_t ns = bytes / 2; if (ns > (1 << 16)) ns = 1 << 16;
    int g = (int)(vol * vol * 65536.0); for (size_t i = 0; i < ns; i++) buf[i] = (int16_t)(((int)pcm[i] * g) >> 16);
    SDL_QueueAudio(audioDev, buf, (uint32_t)(ns * 2)); }
  return I32(env, (int)qms); }
/* fullscreen(on): the desktop's resolution, borderless (F11 / Alt+Enter in window-host.mjs) */
static napi_value n_fullscreen(napi_env env, napi_callback_info info) {
  size_t n = 1; napi_value v[1] = { 0 }; args(env, info, &n, v); if (!open_) return 0; int on = argI(env, v[0], 1);
  waitIdle(); SDL_SetWindowFullscreen(win, on ? 0x1001 : 0); SDL_ShowCursor(on ? 0 : 1);
  /* off: a window still covering the screen (maximized, or as big as the screen) comes back to three quarters of it,
     centred: leaving full screen into a maximized window looked like staying in full screen */
  if (!on) { if (SDL_GetWindowFlags(win) & 0x80) SDL_RestoreWindow(win);
    int r[4], ww = 0, wh = 0, d = SDL_GetWindowDisplayIndex(win); SDL_GetWindowSize(win, &ww, &wh);
    if (d >= 0 && SDL_GetDisplayUsableBounds(d, r) == 0 && r[2] > 0 && (ww * 20 >= r[2] * 19 || wh * 20 >= r[3] * 19)) {
      int nw = r[2] * 3 / 4, nh = r[3] * 3 / 4; SDL_SetWindowSize(win, nw, nh); SDL_SetWindowPosition(win, r[0] + (r[2] - nw) / 2, r[1] + (r[3] - nh) / 2); } }
  SDL_GL_GetDrawableSize(win, &W, &H); return 0; }
static napi_value n_close(napi_env env, napi_callback_info info) {
  napi_value u; napi_get_undefined(env, &u); if (!open_) return u;
  stopThread(); SDL_GL_DeleteContext(ctx); SDL_DestroyWindow(win); SDL_Quit(); open_ = 0; return u; }

EXPORT napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  if (!resolveHost()) return exports;
  struct { const char *n; napi_callback f; } fs[] = { { "open", n_open }, { "poll", n_poll }, { "clear", n_clear }, { "present", n_present }, { "swapInterval", n_swapInterval }, { "pads", n_pads }, { "rumble", n_rumble }, { "audio", n_audio }, { "fullscreen", n_fullscreen }, { "size", n_size }, { "readPixels", n_read }, { "info", n_info }, { "close", n_close },
    { "submit", n_submit }, { "query", n_query }, { "thread", n_thread }, { "stats", n_stats }, { "debug", n_debug } };
  for (unsigned i = 0; i < sizeof fs / sizeof fs[0]; i++) { napi_value f; napi_create_function(env, fs[i].n, (size_t)-1, fs[i].f, 0, &f); napi_set_named_property(env, exports, fs[i].n, f); }
  return exports; }
