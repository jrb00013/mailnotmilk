/**
 * WSL helpers: when mailnotmilk runs inside WSL, the user's daily, signed-in
 * Chrome is usually the Windows one. Find its profile and chrome.exe through
 * the /mnt/<drive> mounts.
 */
import { existsSync, readdirSync, readFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";
import { platform } from "node:os";

export function isWsl() {
  if (platform() !== "linux") return false;
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return true;
  try {
    return /microsoft|wsl/i.test(readFileSync("/proc/version", "utf8"));
  } catch {
    return false;
  }
}

/** Windows user home dirs visible from WSL, e.g. /mnt/c/Users/alice */
export function windowsUserHomes() {
  if (!isWsl()) return [];
  const out = [];
  const users = "/mnt/c/Users";
  const skip = new Set(["All Users", "Default", "Default User", "Public"]);
  try {
    for (const name of readdirSync(users)) {
      if (skip.has(name) || name === "desktop.ini") continue;
      const p = join(users, name);
      if (existsSync(join(p, "AppData"))) out.push(p);
    }
  } catch {
    /* /mnt/c not mounted */
  }
  return out;
}

/** Windows Chrome / Chromium user-data roots (contain "Local State"). */
export function wslChromeUserDataDirs() {
  const out = [];
  for (const home of windowsUserHomes()) {
    for (const rel of [
      "AppData/Local/Google/Chrome/User Data",
      "AppData/Local/Chromium/User Data",
      "AppData/Local/BraveSoftware/Brave-Browser/User Data",
    ]) {
      const p = join(home, rel);
      if (existsSync(join(p, "Local State"))) out.push(p);
    }
  }
  return out;
}

/** Windows chrome.exe paths reachable from WSL. */
export function wslChromeExeCandidates() {
  if (!isWsl()) return [];
  const out = [
    "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe",
    "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  ];
  for (const home of windowsUserHomes()) {
    out.push(join(home, "AppData/Local/Google/Chrome/Application/chrome.exe"));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Windows browser selection + extension staging (WSL)
// ---------------------------------------------------------------------------

const WIN_BROWSERS = [
  {
    id: "chrome",
    label: "Google Chrome",
    proc: "chrome.exe",
    exes: [
      "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe",
      "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    ],
    userData: "AppData/Local/Google/Chrome/User Data",
    localExe: "AppData/Local/Google/Chrome/Application/chrome.exe",
  },
  {
    id: "edge",
    label: "Microsoft Edge",
    proc: "msedge.exe",
    exes: [
      "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
    ],
    userData: "AppData/Local/Microsoft/Edge/User Data",
  },
  {
    id: "brave",
    label: "Brave",
    proc: "brave.exe",
    exes: [
      "/mnt/c/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
      "/mnt/c/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe",
    ],
    userData: "AppData/Local/BraveSoftware/Brave-Browser/User Data",
    localExe: "AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe",
  },
];

function psRunning(proc) {
  try {
    const out = execFileSync("tasklist.exe", ["/FI", `IMAGENAME eq ${proc}`, "/NH"], {
      encoding: "utf8",
      timeout: 15000,
    });
    return out.split(/\r?\n/).filter((l) => l.toLowerCase().includes(proc)).length;
  } catch {
    return 0;
  }
}

/**
 * Windows browsers installed + their signed-in profile + whether running.
 * Sorted: running first (that is the one the user is signed into right now),
 * then chrome, edge, brave.
 */
export function detectWindowsBrowsers() {
  if (!isWsl()) return [];
  const homes = windowsUserHomes();
  const found = [];
  for (const b of WIN_BROWSERS) {
    let exe = b.exes.find((p) => existsSync(p)) || null;
    if (!exe && b.localExe) {
      for (const h of homes) {
        const p = join(h, b.localExe);
        if (existsSync(p)) exe = p;
      }
    }
    if (!exe) continue;
    const userData =
      homes.map((h) => join(h, b.userData)).find((p) => existsSync(join(p, "Local State"))) || null;
    found.push({ id: b.id, label: b.label, exe, userData, running: psRunning(b.proc), proc: b.proc });
  }
  const order = { chrome: 0, edge: 1, brave: 2 };
  return found.sort((a, b) => (b.running > 0) - (a.running > 0) || order[a.id] - order[b.id]);
}

/** Pick a browser: explicit id, else $MAILNOTMILK_WIN_BROWSER, else auto (running + has profile first). */
export function pickWindowsBrowser(pref = null) {
  const want = (pref || process.env.MAILNOTMILK_WIN_BROWSER || "auto").toLowerCase();
  const all = detectWindowsBrowsers();
  if (want !== "auto") return all.find((b) => b.id === want) || null;
  return all.find((b) => b.userData) || all[0] || null;
}

export function toWindowsPath(p) {
  return execFileSync("wslpath", ["-w", p], { encoding: "utf8" }).trim();
}

/** Copy the extension to the Windows side so chrome.exe can load it. */
export function stageExtensionForWindows(srcDir) {
  const home = windowsUserHomes()[0];
  if (!home) throw new Error("no Windows user home found under /mnt/c/Users");
  const dest = join(home, ".mailnotmilk", "extension");
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  cpSync(srcDir, dest, { recursive: true });
  return { wslPath: dest, winPath: toWindowsPath(dest) };
}

/**
 * Start (or restart, only when opted in) a Windows browser with the extension.
 * Chrome ignores --load-extension when it is already running, and Chrome 137+
 * ignores it entirely unless DisableLoadExtensionCommandLineSwitch is off.
 */
export function launchWindowsBrowserWithExtension(
  br,
  winExtPath,
  { url = null, restart = false } = {}
) {
  const running = psRunning(br.proc);
  if (running && !restart) {
    return {
      ok: false,
      needsRestart: true,
      reason:
        `${br.label} is already running; it would ignore --load-extension. ` +
        `Re-run with --restart-browser (closes it, reopens your tabs), or load the folder once via ` +
        `${br.id === "edge" ? "edge" : br.id}://extensions → Developer mode → Load unpacked → ${winExtPath}`,
    };
  }
  if (running && restart) {
    try {
      execFileSync("taskkill.exe", ["/IM", br.proc, "/F"], { stdio: "ignore", timeout: 20000 });
    } catch {
      /* may already be gone */
    }
  }
  const args = [
    `--load-extension=${winExtPath}`,
    "--disable-features=DisableLoadExtensionCommandLineSwitch",
    "--no-first-run",
    "--no-default-browser-check",
  ];
  if (running && restart) args.push("--restore-last-session");
  if (url) args.push(url);
  const child = spawn(br.exe, args, { detached: true, stdio: "ignore" });
  child.unref();
  return { ok: true, pid: child.pid, restarted: Boolean(running) };
}

// ---------------------------------------------------------------------------
// Signed-in profile clone + CDP launch (no manual steps)
// Chrome 136+ refuses --remote-debugging-port on the *default* user-data dir,
// and 139+ dropped --load-extension. A copy of the profile in another
// directory keeps the Google login (same Windows user) and may be debugged.
// ---------------------------------------------------------------------------
const SKIP_DIRS = [
  "Cache", "Code Cache", "GPUCache", "Service Worker", "Media Cache",
  "DawnCache", "GrShaderCache", "ShaderCache", "Crashpad",
];

export function clonedProfileDir() {
  const home = windowsUserHomes()[0];
  if (!home) throw new Error("no Windows user home under /mnt/c/Users");
  return join(home, ".mailnotmilk", "browser-profile");
}

/** Copy Local State + one profile (default "Default") from the signed-in browser. Browser must be closed. */
export function cloneSignedInProfile(br, { profile = "Default", force = false } = {}) {
  if (!br?.userData) throw new Error(`${br?.label || "browser"} has no user-data dir`);
  const dest = clonedProfileDir();
  if (existsSync(join(dest, profile, "Cookies")) && !force) return { dest, reused: true };
  if (psRunning(br.proc)) throw new Error(`${br.label} must be closed to copy its profile (use --restart-browser)`);
  const src = br.userData;
  mkdirSync(join(dest, profile), { recursive: true });
  cpSync(join(src, "Local State"), join(dest, "Local State"));
  const w = toWindowsPath;
  try {
    execFileSync(
      "robocopy.exe",
      [w(join(src, profile)), w(join(dest, profile)), "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/XD", ...SKIP_DIRS],
      { stdio: "ignore", timeout: 300000 }
    );
  } catch (e) {
    // robocopy exit codes 0-7 mean success (bit flags); node throws on non-zero
    if (!(typeof e.status === "number" && e.status < 8)) throw e;
  }
  return { dest, reused: false };
}

/** Launch the browser on the cloned profile with a CDP port. */
export function launchClonedBrowserCdp(br, { port = 9222, url = null, profile = "Default" } = {}) {
  const dest = clonedProfileDir();
  const args = [
    `--user-data-dir=${toWindowsPath(dest)}`,
    `--profile-directory=${profile}`,
    `--remote-debugging-port=${port}`,
    "--no-first-run",
    "--no-default-browser-check",
  ];
  if (url) args.push(url);
  const child = spawn(br.exe, args, { detached: true, stdio: "ignore" });
  child.unref();
  return { ok: true, pid: child.pid, cdpUrl: `http://127.0.0.1:${port}` };
}

export async function waitForCdp(cdpUrl, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${cdpUrl}/json/version`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
