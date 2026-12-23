/**
 * WSL helpers: when mailnotmilk runs inside WSL, the user's daily, signed-in
 * Chrome is usually the Windows one. Find its profile and chrome.exe through
 * the /mnt/<drive> mounts.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
