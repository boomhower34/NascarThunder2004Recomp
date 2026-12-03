/* The WebGL2 calls with objects, strings, data or results, as commands (the encoder: webgl-shim.mjs). Ops:
 *   100 create kind vid          (kind 0 buffer, 1 texture, 2 framebuffer, 3 renderbuffer, 4 sampler, 5 vertex array)
 *   101 createShader vid type    102 createProgram vid        103 delete kind vid (kinds as create, 6 shader, 7 program)
 *   104 shaderSource vid off len 105 bindAttribLocation vid index off len
 *   106 bufferData target off len usage (off -1: no data, len is the size)
 *   107 texImage2D a0..a7 off len    108 texSubImage2D a0..a7 off len (off -1: no data)
 *   109 uniform1uiv loc off count    110 uniform4fv loc off floats    111 clearDepth f    112 present (swap)
 * Queries (the last command of a query block; the result goes to Q): 200 getParameteri p, 201 getParameterf p,
 *   202 getUniformLocation vid off len, 203 getShaderiv vid p, 204 getProgramiv vid p, 205 shader log vid,
 *   206 program log vid, 207 getActiveUniform vid index, 208 read the window's pixels, 209 nothing (wait for the rest)
 * Strings come with a 0 byte after them (len without it). "vid": the encoder's object id; M() is its GL name. */
#define GL_SPECIAL(X) \
  X(void, glGenBuffers, (GLsizei, GLuint*)) X(void, glGenTextures, (GLsizei, GLuint*)) X(void, glGenFramebuffers, (GLsizei, GLuint*)) \
  X(void, glGenRenderbuffers, (GLsizei, GLuint*)) X(void, glGenSamplers, (GLsizei, GLuint*)) X(void, glGenVertexArrays, (GLsizei, GLuint*)) \
  X(void, glDeleteBuffers, (GLsizei, const GLuint*)) X(void, glDeleteTextures, (GLsizei, const GLuint*)) X(void, glDeleteFramebuffers, (GLsizei, const GLuint*)) \
  X(void, glDeleteRenderbuffers, (GLsizei, const GLuint*)) X(void, glDeleteSamplers, (GLsizei, const GLuint*)) X(void, glDeleteVertexArrays, (GLsizei, const GLuint*)) \
  X(GLuint, glCreateShader, (GLuint)) X(GLuint, glCreateProgram, (void)) X(void, glDeleteShader, (GLuint)) X(void, glDeleteProgram, (GLuint)) \
  X(void, glShaderSource, (GLuint, GLsizei, const char* const*, const GLint*)) \
  X(void, glBindAttribLocation, (GLuint, GLuint, const char*)) \
  X(GLint, glGetUniformLocation, (GLuint, const char*)) \
  X(void, glGetShaderiv, (GLuint, GLuint, GLint*)) X(void, glGetProgramiv, (GLuint, GLuint, GLint*)) \
  X(void, glGetShaderInfoLog, (GLuint, GLsizei, GLsizei*, char*)) X(void, glGetProgramInfoLog, (GLuint, GLsizei, GLsizei*, char*)) \
  X(void, glGetActiveUniform, (GLuint, GLuint, GLsizei, GLsizei*, GLint*, GLuint*, char*)) \
  X(void, glGetIntegerv, (GLuint, GLint*)) X(void, glGetFloatv, (GLuint, GLfloat*)) \
  X(void, glBufferData, (GLuint, intptr_t, const void*, GLuint)) \
  X(void, glTexImage2D, (GLuint, GLint, GLint, GLsizei, GLsizei, GLint, GLuint, GLuint, const void*)) \
  X(void, glTexSubImage2D, (GLuint, GLint, GLint, GLint, GLsizei, GLsizei, GLuint, GLuint, const void*)) \
  X(void, glUniform1uiv, (GLint, GLsizei, const GLuint*)) X(void, glUniform4fv, (GLint, GLsizei, const GLfloat*)) \
  X(void, glClearDepth, (double))
GL_SPECIAL(GLDECL)

/* the object map: encoder id -> GL name (used by one thread at a time: the drawing thread, or the caller's) */
static GLuint *vmap; static int32_t vcap;
static GLuint M(int32_t v) { return v > 0 && v < vcap ? vmap[v] : 0; }
static void vset(int32_t v, GLuint name) {
  if (v <= 0) return;
  if (v >= vcap) { int32_t nc = vcap ? vcap : 4096; while (nc <= v) nc *= 2; GLuint *m = SDL_realloc(vmap, (size_t)nc * 4); if (!m) return;
    for (int32_t i = vcap; i < nc; i++) m[i] = 0; vmap = m; vcap = nc; }
  vmap[v] = name; }
static float F(int32_t v) { union { int32_t i; float f; } u; u.i = v; return u.f; }
/* a query's answer: type 1 int, 2 float, 3 string (sbuf), 4 active uniform (sbuf, size, utype), 5 pixels */
static char sbuf[1 << 20];
static struct { int type; int32_t i, size; uint32_t utype; float f; int32_t len; uint8_t *px; int pw, ph; } Q;
static int swapReq = -2;                  /* a swap interval to set before the next present (-2: none) */
static uint64_t perfNow(void);
static double swapT;                      /* (ticks in the presents, for the timing line) */

static int dbg = 0; static double dbgT; static int32_t dbgOp;   /* (tests: the slowest single command) */
static const int32_t *exec1(const int32_t *c, const int32_t *e, const uint8_t *A);
static int exec(const int32_t *c, const int32_t *e, const uint8_t *A) {
  if (!dbg) return exec1(c, e, A) ? 0 : -1;
  while (c < e) { uint64_t t0 = perfNow(); int32_t op = *c; c = exec1(c, c + 1, A); if (!c) return -1;   /* (one command at a time, timed) */
    double d = (double)(perfNow() - t0); if (d > dbgT) { dbgT = d; dbgOp = op; } }
  return 0; }
static const int32_t *exec1(const int32_t *c, const int32_t *e, const uint8_t *A) {
#define P(o) ((o) < 0 ? (const void*)0 : (const void*)(A + (o)))
  while (c < e) switch (*c) {
    GL_SIMPLE_CASES
    case 100: { GLuint id = 0; switch (c[1]) { case 0: glGenBuffers(1, &id); break; case 1: glGenTextures(1, &id); break; case 2: glGenFramebuffers(1, &id); break;
        case 3: glGenRenderbuffers(1, &id); break; case 4: glGenSamplers(1, &id); break; case 5: glGenVertexArrays(1, &id); break; } vset(c[2], id); c += 3; break; }
    case 101: vset(c[1], glCreateShader((GLuint)c[2])); c += 3; break;
    case 102: vset(c[1], glCreateProgram()); c += 2; break;
    case 103: { GLuint id = M(c[2]); switch (id ? c[1] : -1) { case 0: glDeleteBuffers(1, &id); break; case 1: glDeleteTextures(1, &id); break; case 2: glDeleteFramebuffers(1, &id); break;
        case 3: glDeleteRenderbuffers(1, &id); break; case 4: glDeleteSamplers(1, &id); break; case 5: glDeleteVertexArrays(1, &id); break;
        case 6: glDeleteShader(id); break; case 7: glDeleteProgram(id); break; } vset(c[2], 0); c += 3; break; }
    case 104: { const char *s = (const char*)P(c[2]); GLint len = c[3]; glShaderSource(M(c[1]), 1, &s, &len); c += 4; break; }
    case 105: glBindAttribLocation(M(c[1]), (GLuint)c[2], (const char*)P(c[3])); c += 5; break;
    case 106: glBufferData((GLuint)c[1], (intptr_t)c[3], P(c[2]), (GLuint)c[4]); c += 5; break;
    case 107: glTexImage2D((GLuint)c[1], c[2], c[3], c[4], c[5], c[6], (GLuint)c[7], (GLuint)c[8], P(c[9])); c += 11; break;
    case 108: glTexSubImage2D((GLuint)c[1], c[2], c[3], c[4], c[5], c[6], (GLuint)c[7], (GLuint)c[8], P(c[9])); c += 11; break;
    case 109: if (c[3] > 0) glUniform1uiv(c[1], c[3], (const GLuint*)P(c[2])); c += 4; break;
    case 110: if (c[3] >= 4) glUniform4fv(c[1], c[3] / 4, (const GLfloat*)P(c[2])); c += 4; break;
    case 111: glClearDepth(F(c[1])); c += 2; break;
    case 112: { if (swapReq != -2) { SDL_GL_SetSwapInterval(swapReq); swapReq = -2; } uint64_t t0 = perfNow(); SDL_GL_SwapWindow(win); swapT += (double)(perfNow() - t0); c += 1; break; }
    case 200: Q.type = 1; Q.i = 0; glGetIntegerv((GLuint)c[1], &Q.i); c += 2; break;
    case 201: Q.type = 2; Q.f = 0; glGetFloatv((GLuint)c[1], &Q.f); c += 2; break;
    case 202: Q.type = 1; Q.i = glGetUniformLocation(M(c[1]), (const char*)P(c[2])); c += 4; break;
    case 203: Q.type = 1; Q.i = 0; glGetShaderiv(M(c[1]), (GLuint)c[2], &Q.i); c += 3; break;
    case 204: Q.type = 1; Q.i = 0; glGetProgramiv(M(c[1]), (GLuint)c[2], &Q.i); c += 3; break;
    case 205: Q.type = 3; Q.len = 0; glGetShaderInfoLog(M(c[1]), sizeof sbuf - 1, &Q.len, sbuf); c += 2; break;
    case 206: Q.type = 3; Q.len = 0; glGetProgramInfoLog(M(c[1]), sizeof sbuf - 1, &Q.len, sbuf); c += 2; break;
    case 207: Q.type = 4; Q.len = 0; Q.size = 0; Q.utype = 0; glGetActiveUniform(M(c[1]), (GLuint)c[2], 4096, &Q.len, &Q.size, &Q.utype, sbuf); c += 3; break;
    case 208: { Q.type = 5; if (Q.px) SDL_free(Q.px); Q.pw = W; Q.ph = H; Q.px = SDL_malloc((size_t)W * H * 4 + 4);
      glBindFramebuffer(0x8D40, 0); glFinish(); if (Q.px) glReadPixels(0, 0, W, H, GL_RGBA, GL_UNSIGNED_BYTE, Q.px); c += 1; break; }
    case 209: Q.type = 0; c += 1; break;
    default: return 0;
  }
  return c;
#undef P
}
