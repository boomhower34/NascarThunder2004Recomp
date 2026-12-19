// window-settings.mjs — the game window's own settings menu (F10): graphics, sound, display, keyboard keys,
// controllers and wheels, drawn over the game with the overlay text (window-overlay.mjs) and worked with the keyboard
// or a controller. It changes the same settings the page keeps (nt04.gfx / audio / keys / wheels / boardButton,
// through window-host's store and a "storage" event), so the controls page and this menu agree. While it is open
// the game gets no input.
import { Pic, rgba } from "./window-overlay.mjs";

const WHEEL_BUTTONS = ["A", "B", "X", "Y", "WHITE", "BLACK", "START", "BACK", "LTHUMB", "RTHUMB", "UP", "DOWN", "LEFT", "RIGHT"];
const BOARD_BUTTONS = [[-1, "none"], [11, "R3 (right stick click)"], [10, "L3 (left stick click)"], [8, "Back / View"], [4, "LB"], [5, "RB"], [3, "Y"], [2, "X"], [12, "D-pad up"], [13, "D-pad down"], [14, "D-pad left"], [15, "D-pad right"]];
const AA = [0, 2, 4, 8], SCALE = [1, 2, 3, 4], AF = [0, 1, 2, 4, 8, 16], AF_NAME = { 0: "off", 1: "trilinear" };
const FPS = [30, 60, 120], FPS_NAME = { 30: "30", 60: "60 (the game's own)", 120: "120 (in-between frames)" };
const SHARP = [0, 25, 50, 75, 100], BLOOM = [0, 15, 30, 50], BLOOM_NAME = { 0: "off", 15: "low", 30: "medium", 50: "high" }, COLOR = [0, 1, 2], COLOR_NAME = ["the game's own", "vivid", "film"];
const COL = { panel: rgba("rgba(10,12,18,.92)"), border: rgba("rgba(255,255,255,.14)"), title: rgba("#fff"), text: rgba("#dde1e8"), dim: rgba("#8d95a5"), sel: rgba("rgba(122,162,255,.22)"),
  selBar: rgba("#7aa2ff"), value: rgba("#ffd24a"), note: rgba("#9fe0b0"), warn: rgba("#ffb080") };
const devKey = id => id.replace(/\s+/g, " ").trim();
const cycle = (list, cur, d) => { const i = list.indexOf(cur); return list[((i < 0 ? 0 : i) + d + list.length) % list.length]; };

export class SettingsMenu {
  // env: { ov (Overlays), get(k) / set(k, v) (the window's store), pads() (raw devices), sendKey(code) (to the page),
  //        fullscreen() / setFullscreen(on), status() / setStatus(on), defaults (DEFAULT_KEYS), inputs (pad input names) }
  constructor(env) { this.e = env; this.open = false; this.stack = []; this.sel = 0; this.note = ""; this.capture = null; this.dirty = true; this.devIx = 0; this.padPrev = new Map(); this.repeatAt = 0; }
  toggle() { this.open = !this.open; this.stack = this.open ? ["main"] : []; this.sel = 0; this.note = ""; this.capture = null; this.dirty = true; this.padPrev.clear(); }
  J(k) { try { return JSON.parse(this.e.get(k) ?? "null"); } catch { return null; } }
  gfx() { return { aa: 0, scale: 1, af: 0, fxaa: 0, sharpen: 0, bloom: 0, color: 0, fps: 60, vsync: 0, cam: 0, ...(this.J("nt04.gfx") ?? {}) }; }
  setGfx(k, v) { this.e.set("nt04.gfx", JSON.stringify({ ...this.gfx(), [k]: v })); }
  audio() { return { volume: 0.7, muted: false, ...(this.J("nt04.audio") ?? {}) }; }
  keys() { return this.J("nt04.keys") ?? this.e.defaults; }
  wheels() { return this.J("nt04.wheels") ?? {}; }
  dev() { const p = this.e.pads(); return p.length ? p[Math.min(this.devIx, p.length - 1)] : null; }
  prof(create) { const d = this.dev(); if (!d) return null; const w = this.wheels(), k = devKey(d.id);
    if (!w[k] && create) w[k] = { on: true, steer: { axis: 0, invert: false, center: 0 }, throttle: null, brake: null, lock: 0.5, deadzone: 0.01, gamma: 1, buttons: d.mapping === "standard" ? { A: 0, B: 1, X: 2, Y: 3, WHITE: 4, BLACK: 5, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } : {}, hat: -1 };
    return w[k] ? { all: w, p: w[k] } : null; }
  saveProf(all) { this.e.set("nt04.wheels", JSON.stringify(all)); }
  editProf(f) { const r = this.prof(true); if (!r) { this.note = "No controller found: plug it in and press a button."; return; } f(r.p); this.saveProf(r.all); }

  // ---- the pages: items { label, value?, left?, right?, enter? }
  items() {
    const page = this.stack.at(-1), g = this.gfx(), a = this.audio(), go = p => () => { this.stack.push(p); this.sel = 0; this.note = ""; };
    if (page === "main") return [
      { label: "Graphics", enter: go("gfx") }, { label: "Sound", enter: go("sound") }, { label: "Display", enter: go("display") },
      { label: "Keyboard keys", enter: go("keys") }, { label: "Controllers and wheels", enter: go("pads") }, { label: "Close", enter: () => this.toggle() }];
    if (page === "gfx") return [
      { label: "Antialiasing", value: g.aa ? `${g.aa}x` : "off", left: () => this.setGfx("aa", cycle(AA, g.aa, -1)), right: () => this.setGfx("aa", cycle(AA, g.aa, 1)) },
      { label: "Render scale", value: `${g.scale}x (${640 * g.scale} x ${480 * g.scale})`, left: () => this.setGfx("scale", cycle(SCALE, g.scale, -1)), right: () => this.setGfx("scale", cycle(SCALE, g.scale, 1)) },
      { label: "Texture filtering", value: AF_NAME[g.af] ?? `anisotropic ${g.af}x`, left: () => this.setGfx("af", cycle(AF, g.af, -1)), right: () => this.setGfx("af", cycle(AF, g.af, 1)) },
      { label: "Edge smoothing (FXAA)", value: g.fxaa ? "on" : "off", enter: () => this.setGfx("fxaa", g.fxaa ? 0 : 1), left: () => this.setGfx("fxaa", g.fxaa ? 0 : 1), right: () => this.setGfx("fxaa", g.fxaa ? 0 : 1) },
      { label: "Sharpening", value: g.sharpen ? `${g.sharpen}%` : "off", left: () => this.setGfx("sharpen", cycle(SHARP, g.sharpen, -1)), right: () => this.setGfx("sharpen", cycle(SHARP, g.sharpen, 1)) },
      { label: "Bloom (glow)", value: BLOOM_NAME[g.bloom] ?? `${g.bloom}%`, left: () => this.setGfx("bloom", cycle(BLOOM, g.bloom, -1)), right: () => this.setGfx("bloom", cycle(BLOOM, g.bloom, 1)) },
      { label: "Colour", value: COLOR_NAME[g.color] ?? COLOR_NAME[0], left: () => this.setGfx("color", cycle(COLOR, g.color, -1)), right: () => this.setGfx("color", cycle(COLOR, g.color, 1)) },
      { label: "Camera bounce (chase view)", value: ["the game's", "reduced", "steady"][g.cam | 0] ?? "the game's", left: () => this.setGfx("cam", ((g.cam | 0) + 2) % 3), right: () => this.setGfx("cam", ((g.cam | 0) + 1) % 3) },
      { label: "Sync to the monitor (vsync)", value: g.vsync ? "on" : "off", enter: () => this.setGfx("vsync", g.vsync ? 0 : 1), left: () => this.setGfx("vsync", g.vsync ? 0 : 1), right: () => this.setGfx("vsync", g.vsync ? 0 : 1) },
      { label: "Frame rate", value: (FPS_NAME[g.fps] ?? `${g.fps}`) + (g.fps === 120 && this.J("nt04.fpsNote") ? ` — too heavy (${this.J("nt04.fpsNote").rate}/s): shown as 60; lower Render scale or AA` : ""), left: () => this.setGfx("fps", cycle(FPS, g.fps, -1)), right: () => this.setGfx("fps", cycle(FPS, g.fps, 1)) },
      { label: "Full screen", value: this.e.fullscreen() ? "on" : "off", left: () => this.e.setFullscreen(!this.e.fullscreen()), right: () => this.e.setFullscreen(!this.e.fullscreen()), enter: () => this.e.setFullscreen(!this.e.fullscreen()) }];
    if (page === "sound") { const vol = v => this.e.set("nt04.audio", JSON.stringify({ ...a, volume: Math.max(0, Math.min(1, Math.round(v * 20) / 20)) }));
      return [{ label: "Volume", value: `${Math.round(a.volume * 100)}%`, left: () => vol(a.volume - 0.05), right: () => vol(a.volume + 0.05) },
        { label: "Mute", value: a.muted ? "on" : "off", enter: () => this.e.set("nt04.audio", JSON.stringify({ ...a, muted: !a.muted })), left: () => this.e.set("nt04.audio", JSON.stringify({ ...a, muted: !a.muted })), right: () => this.e.set("nt04.audio", JSON.stringify({ ...a, muted: !a.muted })) }]; }
    if (page === "display") { const wide = this.e.get("nt04.aspect") === "wide", board = this.e.get("nt04.board") !== "off", st = this.e.status();
      return [{ label: "Picture", value: wide ? "wide (16:9 menus)" : "4:3 stretched (as on a TV)", enter: () => this.e.sendKey("F3"), left: () => this.e.sendKey("F3"), right: () => this.e.sendKey("F3") },
        { label: "Race leaderboard (F4)", value: board ? "shown" : "hidden", enter: () => this.e.sendKey("F4"), left: () => this.e.sendKey("F4"), right: () => this.e.sendKey("F4") },
        { label: "Status line (F9)", value: st ? "shown" : "hidden", enter: () => this.e.setStatus(!st), left: () => this.e.setStatus(!st), right: () => this.e.setStatus(!st) }]; }
    if (page === "keys") { const km = this.keys(), byInput = {}; for (const [k, v] of Object.entries(km)) for (const i of v) (byInput[i] ??= []).push(k.replace(/^Key|^Digit/, ""));
      return [...this.e.inputs.map(inp => ({ label: inp, value: this.capture?.what === "key" && this.capture.input === inp ? "press a key… (Esc: cancel)" : (byInput[inp] ?? []).join(", ") || "—",
          enter: () => { this.capture = { what: "key", input: inp }; this.note = `Press a key for ${inp}: a key already on it is taken off.`; } })),
        { label: "Back to the defaults", enter: () => { this.e.set("nt04.keys", null); this.note = "Keys back to the defaults."; } }]; }
    if (page === "pads") { const pads = this.e.pads(), d = this.dev(), r = this.prof(false), p = r?.p, on = !!(p && p.on !== false && p.steer);
      const bb = this.e.get("nt04.boardButton") != null ? +this.e.get("nt04.boardButton") : 11, bbName = (BOARD_BUTTONS.find(x => x[0] === bb) ?? [bb, `button ${bb}`])[1];
      const ax = q => q && q.axis >= 0 ? `axis ${q.axis}${q.dev ? " (other device)" : ""}` : "not set";
      const items = [{ label: "Device", value: d ? `${d.id.replace(/\s*\(.*$/, "").slice(0, 34)}  (${this.devIx + 1}/${pads.length})` : "none found", left: () => { this.devIx = (this.devIx - 1 + pads.length) % Math.max(1, pads.length); }, right: () => { this.devIx = (this.devIx + 1) % Math.max(1, pads.length); } },
        { label: "Leaderboard tabs button", value: this.capture?.what === "board" ? "press a button…" : bbName, left: () => this.e.set("nt04.boardButton", String(cycle(BOARD_BUTTONS.map(x => x[0]), bb, -1))), right: () => this.e.set("nt04.boardButton", String(cycle(BOARD_BUTTONS.map(x => x[0]), bb, 1))),
          enter: () => { this.capture = { what: "board", held: this.heldAll() }; this.note = "Press the button on any controller."; } },
        { label: "Use as a wheel", value: on ? "yes" : "no", enter: () => this.editProf(q => { q.on = !on; }), left: () => this.editProf(q => { q.on = !on; }), right: () => this.editProf(q => { q.on = !on; }) }];
      if (!d) return items;
      const cap = (what, text, ms) => () => { const devs = what === "throttle" || what === "brake" ? pads : [d]; this.capture = { what, t: performance.now(), ms, devs: devs.map(x => devKey(x.id)), base: devs.map(x => [...x.axes]), min: devs.map(x => [...x.axes]), max: devs.map(x => [...x.axes]) }; this.note = text; };
      items.push(
        { label: "Set steering", value: this.capture?.what === "steer" ? "turn…" : p ? `axis ${p.steer.axis}` : "not set", enter: cap("steer", "Turn the wheel all the way left, then right, then let it centre (5 s).", 5000) },
        { label: "Set throttle", value: this.capture?.what === "throttle" ? "press…" : ax(p?.throttle), enter: cap("throttle", "Press the throttle all the way down and release it (4 s).", 4000) },
        { label: "Set brake", value: this.capture?.what === "brake" ? "press…" : ax(p?.brake), enter: cap("brake", "Press the brake all the way down and release it (4 s).", 4000) },
        { label: "Set d-pad (hat)", value: this.capture?.what === "hat" ? "hold up…" : p?.hat >= 0 ? `hat axis ${p.hat}` : "buttons", enter: cap("hat", "Press up on the d-pad (or hat) and hold it.", 6000) },
        { label: "Invert steering", value: p?.steer?.invert ? "yes" : "no", enter: () => this.editProf(q => { q.steer.invert = !q.steer.invert; }), left: () => this.editProf(q => { q.steer.invert = !q.steer.invert; }), right: () => this.editProf(q => { q.steer.invert = !q.steer.invert; }) },
        { label: "Full lock at", value: `${Math.round((p?.lock ?? 0.5) * 100)}% of the rotation`, left: () => this.editProf(q => { q.lock = Math.max(0.05, Math.round(((q.lock ?? 0.5) - 0.05) * 100) / 100); }), right: () => this.editProf(q => { q.lock = Math.min(1, Math.round(((q.lock ?? 0.5) + 0.05) * 100) / 100); }) },
        { label: "Centre dead zone", value: `${((p?.deadzone ?? 0.01) * 100).toFixed(1)}%`, left: () => this.editProf(q => { q.deadzone = Math.max(0, Math.round(((q.deadzone ?? 0.01) - 0.005) * 1000) / 1000); }), right: () => this.editProf(q => { q.deadzone = Math.min(0.2, Math.round(((q.deadzone ?? 0.01) + 0.005) * 1000) / 1000); }) },
        { label: "Steering curve", value: (p?.gamma ?? 1).toFixed(1), left: () => this.editProf(q => { q.gamma = Math.max(0.5, Math.round(((q.gamma ?? 1) - 0.1) * 10) / 10); }), right: () => this.editProf(q => { q.gamma = Math.min(3, Math.round(((q.gamma ?? 1) + 0.1) * 10) / 10); }) },
        { label: "Wheel buttons", enter: () => { this.stack.push("buttons"); this.sel = 0; this.note = ""; } },
        { label: "Forget this device's set-up", enter: () => { const all = this.wheels(); delete all[devKey(d.id)]; this.saveProf(all); this.note = "Forgotten: it works as a plain controller."; } });
      return items; }
    if (page === "buttons") { const p = this.prof(false)?.p;
      return WHEEL_BUTTONS.map(b => ({ label: b, value: this.capture?.what === "button" && this.capture.name === b ? "press the wheel button…" : p?.buttons?.[b] >= 0 ? `button ${p.buttons[b]}` : "—",
        enter: () => { const d = this.dev(); if (!d) return; this.capture = { what: "button", name: b, t: performance.now(), held: d.buttons.map(x => x.pressed) }; this.note = `Press the wheel's button for ${b}.`; } })); }
    return [];
  }
  heldAll() { return new Map(this.e.pads().map(d => [d.id, d.buttons.map(x => x.pressed)])); }

  // ---- input: keyboard (KeyboardEvent codes); true when the menu used it
  key(code) {
    if (!this.open) return false;
    this.dirty = true;
    if (this.capture?.what === "key") {
      if (code === "Escape") { this.capture = null; this.note = ""; return true; }
      const km = { ...this.keys() }, inp = this.capture.input, cur = km[code] ?? [];
      km[code] = cur.includes(inp) ? cur.filter(x => x !== inp) : [...cur, inp]; if (!km[code].length) delete km[code];
      this.e.set("nt04.keys", JSON.stringify(km)); this.note = `${code.replace(/^Key|^Digit/, "")} ${cur.includes(inp) ? "taken off" : "now"} ${inp}.`; this.capture = null; return true;
    }
    const act = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", Enter: "enter", Space: "enter", NumpadEnter: "enter", Escape: "back", Backspace: "back" }[code];
    if (act) this.act(act);
    return true;
  }
  act(a) {
    this.dirty = true;
    if (this.capture && a === "back") { this.capture = null; this.note = ""; return; }
    if (this.capture) return;
    const it = this.items(), n = it.length;
    if (a === "up") this.sel = (this.sel - 1 + n) % n; else if (a === "down") this.sel = (this.sel + 1) % n;
    else if (a === "left") it[this.sel]?.left?.(); else if (a === "right") it[this.sel]?.right?.();
    else if (a === "enter") (it[this.sel]?.enter ?? it[this.sel]?.right)?.();
    else if (a === "back") { this.stack.pop(); this.sel = 0; this.note = ""; if (!this.stack.length) this.open = false; }
  }
  // ---- each frame while open: controller navigation (any standard pad; a set-up wheel's d-pad and A / B) and captures
  tick(now) {
    if (!this.open) return;
    const pads = this.e.pads();
    if (this.stack.at(-1) === "pads" || this.stack.at(-1) === "buttons" || this.capture) this.dirty = true;   // (live values)
    if (this.capture) { this.runCapture(pads, now); return; }
    const wheels = this.wheels(); let dir = null;
    for (const d of pads) {
      const prof = wheels[devKey(d.id)], b = i => i >= 0 && !!d.buttons[i]?.pressed;
      const m = d.mapping === "standard" ? { up: b(12) || d.axes[1] < -0.6, down: b(13) || d.axes[1] > 0.6, left: b(14) || d.axes[0] < -0.6, right: b(15) || d.axes[0] > 0.6, enter: b(0), back: b(1) || b(9) }
        : prof ? { up: b(prof.buttons?.UP), down: b(prof.buttons?.DOWN), left: b(prof.buttons?.LEFT), right: b(prof.buttons?.RIGHT), enter: b(prof.buttons?.A), back: b(prof.buttons?.B) } : null;
      if (!m) continue;
      if (prof?.hat >= 0) { const h = d.axes[prof.hat]; if (h > -1.1 && h < 1.1) { const k = Math.round((h + 1) / (2 / 7)); m.up ||= [0, 1, 7].includes(k); m.right ||= [1, 2, 3].includes(k); m.down ||= [3, 4, 5].includes(k); m.left ||= [5, 6, 7].includes(k); } }
      const prev = this.padPrev.get(d.id) ?? {}; this.padPrev.set(d.id, m);
      for (const a of ["enter", "back"]) if (m[a] && !prev[a]) dir = a;
      for (const a of ["up", "down", "left", "right"]) if (m[a] && (!prev[a] || now > this.repeatAt)) { if (!prev[a]) this.repeatAt = now + 400; else this.repeatAt = now + 110; dir = a; }
    }
    if (dir) this.act(dir);
  }
  runCapture(pads, now) {
    const c = this.capture, d = this.dev();
    if (c.what === "key") return;
    if (c.what === "board") { for (const x of pads) { const was = c.held.get(x.id) ?? [], i = x.buttons.findIndex((b, k) => b.pressed && !was[k]); if (i >= 0) { this.e.set("nt04.boardButton", String(i)); this.note = `Leaderboard tabs: button ${i}.`; this.capture = null; return; } } return; }
    if (!d) { this.capture = null; return; }
    if (c.what === "button") { const i = d.buttons.findIndex((b, k) => b.pressed && !c.held[k]);
      if (i >= 0) { this.editProf(q => { q.buttons[c.name] = i; }); this.note = `${c.name} = button ${i}.`; this.capture = null; } else if (now - c.t > 8000) { this.note = "No button pressed."; this.capture = null; } return; }
    let bd = 0, best = 0, bestR = -1;
    c.devs.forEach((k, j) => { const x = pads.find(y => devKey(y.id) === k); if (!x) return; x.axes.forEach((v, i) => { c.min[j][i] = Math.min(c.min[j][i] ?? v, v); c.max[j][i] = Math.max(c.max[j][i] ?? v, v); const r = c.max[j][i] - c.min[j][i]; if (r > bestR) { bestR = r; bd = j; best = i; } }); });
    if (c.what === "hat") { const i = d.axes.findIndex((v, k) => Math.abs(v - c.base[0][k]) > 0.3 && Math.abs(v + 1) < 0.1);
      if (i >= 0) { this.editProf(q => { q.hat = i; }); this.note = `D-pad = hat axis ${i}.`; this.capture = null; }
      else if (now - c.t > c.ms) { this.editProf(q => { q.hat = -1; }); this.note = "No hat moved: set UP / DOWN / LEFT / RIGHT under Wheel buttons."; this.capture = null; } return; }
    if (now - c.t < c.ms) return;
    if (bestR < 0.5) this.note = "Nothing moved far enough: try again.";
    else if (c.what === "steer") { const v = d.axes[best]; this.editProf(q => { q.steer = { axis: best, invert: q.steer?.invert ?? false, center: Math.abs(v) < 0.15 ? v : 0 }; q.on = true; }); this.note = `Steering = axis ${best}. Turning left should steer left (else: Invert steering).`; }
    else { const rest = c.base[bd][best], full = Math.abs(c.max[bd][best] - rest) > Math.abs(c.min[bd][best] - rest) ? c.max[bd][best] : c.min[bd][best], dk = c.devs[bd];
      this.editProf(q => { q[c.what] = { axis: best, rest, full, ...(dk !== devKey(d.id) ? { dev: dk } : {}) }; }); this.note = `${c.what === "throttle" ? "Throttle" : "Brake"} = axis ${best}.`; }
    this.capture = null;
  }

  // ---- the picture: a panel in the middle of the window
  render(W, H) {
    const ov = this.e.ov; if (!ov.ok) return null;
    const px = Math.max(13, Math.min(34, H / 42)), lh = Math.round(px * 1.65), sm = px * 0.8, font = ov.font, bold = ov.bold;
    const items = this.items(), page = this.stack.at(-1), title = { main: "Settings", gfx: "Graphics", sound: "Sound", display: "Display", keys: "Keyboard keys", pads: "Controllers and wheels", buttons: "Wheel buttons" }[page] ?? "Settings";
    const w = Math.round(Math.min(W - 2 * px, px * 34)), maxRows = Math.max(4, Math.floor((H * 0.8 - lh * 5) / lh)), rows = Math.min(items.length, maxRows);
    const top = Math.max(0, Math.min(this.sel - Math.floor(rows / 2), items.length - rows));
    const live = page === "pads" || page === "buttons", liveText = live && this.dev() ? this.liveText() : "";
    const h = Math.round(lh * 1.5 + rows * lh + lh * 0.4 + (liveText ? lh : 0) + (this.note ? lh : 0) + lh * 1.1);
    const pic = new Pic(w, h), base = (y, hh, size) => y + (hh - (font.asc - font.desc) * size / font.upm) / 2 + font.asc * size / font.upm;
    pic.rect(0, 0, w, h, COL.border, px * 0.5); pic.rect(1, 1, w - 2, h - 2, COL.panel, px * 0.5 - 1);
    let y = Math.round(lh * 0.25);
    pic.text(bold, title, px * 1.15, px, base(y, lh, px * 1.15), COL.title);
    const crumb = this.stack.length > 1 ? "Esc / B: back" : "F10: close"; pic.text(font, crumb, sm, w - px - ov.wid(crumb, sm), base(y, lh, sm), COL.dim); y += Math.round(lh * 1.25);
    for (let i = top; i < top + rows; i++) {
      const it = items[i], on = i === this.sel;
      if (on) { pic.rect(px * 0.5, y, w - px, lh, COL.sel, px * 0.25); pic.rect(px * 0.5, y + lh * 0.2, px * 0.18, lh * 0.6, COL.selBar); }
      pic.text(font, it.label, px, px * 1.2, base(y, lh, px), on ? COL.title : COL.text);
      if (it.value !== undefined) { const v = (it.left && on ? "‹  " : "") + it.value + (it.right && on ? "  ›" : ""), vw = ov.wid(v, px); pic.text(font, v, px, w - px * 1.2 - vw, base(y, lh, px), COL.value); }
      else if (it.enter && !/Close|defaults|Forget/.test(it.label)) pic.text(font, "›", px, w - px * 1.6, base(y, lh, px), COL.dim);
      y += lh;
    }
    if (items.length > rows) pic.text(font, `${top + 1}–${top + rows} of ${items.length}`, sm, w - px - ov.wid(`${top + 1}–${top + rows} of ${items.length}`, sm), base(y, lh * 0.6, sm), COL.dim);
    y += Math.round(lh * 0.4);
    if (liveText) { pic.text(font, liveText, sm, px, base(y, lh, sm), COL.dim); y += lh; }
    if (this.note) { pic.text(font, this.note, sm, px, base(y, lh, sm), /^No |Nothing/.test(this.note) ? COL.warn : COL.note); y += lh; }
    const help = "↑↓ choose   ←→ change   Enter / A select   Esc / B back";
    pic.text(font, help, sm, (w - ov.wid(help, sm)) / 2, base(y, lh, sm), COL.dim);
    return { pic, w, h };
  }
  liveText() { const d = this.dev(); const ax = d.axes.map((v, i) => Math.abs(v) > 1.1 ? null : `a${i} ${v >= 0 ? "+" : ""}${v.toFixed(2)}`).filter(Boolean).slice(0, 8).join("  "), bt = d.buttons.map((b, i) => b.pressed ? i : null).filter(x => x !== null);
    return `${ax}${bt.length ? `   buttons ${bt.join(" ")}` : ""}`; }
}
