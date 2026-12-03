// app-window.mjs — the launcher and the game's tool pages in windows of their own: a Chromium browser (Chrome, Edge,
// Chromium, Brave) in app mode (--app: no tabs, no address bar), which every Windows has (Edge). The browser's own
// profile is used, so the pages keep what they stored before. Without such a browser: the default browser, a tab.
// Firefox has no app mode (it dropped it in 2021): when it is the browser found (or picked), pages open in a new
// Firefox window, with its tabs and address bar. NT04_APP_BROWSER=<path to the browser> picks one; =none: a tab.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

let found;
function browser() {
  if (found !== undefined) return found;
  const env = process.env.NT04_APP_BROWSER;
  if (env) return (found = env === "none" || !existsSync(env) ? null : env);
  const E = process.env, list = [];
  if (process.platform === "win32") {
    for (const base of [E["ProgramFiles"], E["ProgramFiles(x86)"], E.LOCALAPPDATA].filter(Boolean)) list.push(join(base, "Google", "Chrome", "Application", "chrome.exe"));
    for (const base of [E["ProgramFiles(x86)"], E["ProgramFiles"], E.LOCALAPPDATA].filter(Boolean)) list.push(join(base, "Microsoft", "Edge", "Application", "msedge.exe"));
    for (const base of [E["ProgramFiles"], E.LOCALAPPDATA].filter(Boolean)) list.push(join(base, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"));
    for (const base of [E["ProgramFiles"], E["ProgramFiles(x86)"]].filter(Boolean)) list.push(join(base, "Mozilla Firefox", "firefox.exe"));
  } else if (process.platform === "darwin") {
    for (const app of ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"]) for (const root of ["/Applications", join(E.HOME ?? "", "Applications")]) list.push(`${root}/${app}.app/Contents/MacOS/${app}`);
    for (const root of ["/Applications", join(E.HOME ?? "", "Applications")]) list.push(`${root}/Firefox.app/Contents/MacOS/firefox`);
  } else {
    for (const n of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser", "firefox"]) {
      const r = spawnSync("which", [n], { encoding: "utf8" }); if (r.status === 0 && r.stdout.trim()) list.push(r.stdout.trim()); }
  }
  return (found = list.find(f => existsSync(f)) ?? null);
}
// open url in a window of its own (w x h when the browser starts with it); false: only a tab could be opened
export function openAppWindow(url, { width = 1280, height = 900 } = {}) {
  const b = browser();
  if (b) {
    const firefox = /firefox(\.exe)?$/i.test(b), args = firefox ? ["-new-window", url] : [`--app=${url}`, `--window-size=${width},${height}`];
    try { spawn(b, args, { stdio: "ignore", detached: true, windowsHide: false }).unref(); return true; } catch {}
  }
  const [c, a] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(c, a, { stdio: "ignore", detached: true, windowsHide: true }).unref(); } catch {}
  return false;
}
// a page address that may be opened this way: our own servers only
export const localUrl = u => { try { const x = new URL(u); return x.protocol === "http:" && ["localhost", "127.0.0.1"].includes(x.hostname) ? x.href : null; } catch { return null; } };
