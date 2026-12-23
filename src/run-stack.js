/**
 * Background hub + browser relay.
 * Always (re)registers the Chrome extension, then prefers it → CDP → Playwright.
 */

import { ensureHub, openUrl } from "./open.js";
import * as browser from "./browser.js";
import { relayTick } from "./relay.js";
import { cdpUp, ensureChromeCdp } from "./chrome-session.js";
import * as ext from "./ext-client.js";
import {
  installChromeExtension,
  extensionInstallHint,
  launchChromeWithExtension,
} from "./extension-install.js";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dataDir } from "./paths.js";
import {
  isWsl,
  pickWindowsBrowser,
  stageExtensionForWindows,
  launchWindowsBrowserWithExtension,
  cloneSignedInProfile,
  launchClonedBrowserCdp,
  waitForCdp,
} from "./wsl.js";

export async function cdpAvailable(cdpUrl = "http://127.0.0.1:9222") {
  return cdpUp(cdpUrl);
}

/** Repo extension source (fallback). Prefer installed copy under dataDir. */
export function extensionDir() {
  const installed = join(dataDir(), "extension-dist", "extension");
  if (existsSync(join(installed, "manifest.json"))) return installed;
  return join(dirname(fileURLToPath(import.meta.url)), "..", "extension");
}

/** Wait until the Chrome extension has said hello (or timeout). */
export async function waitForExtension({ timeoutMs = 15000 } = {}) {
  const start = Date.now();
  let st = await ext.extStatus();
  while (Date.now() - start < timeoutMs) {
    if (st.connected || st.lastHello) return st;
    await new Promise((r) => setTimeout(r, 400));
    st = await ext.extStatus();
  }
  return st;
}

function siteHomeUrl(site) {
  // Prefer browser.js site registry when available; env override; else treat
  // `site` as a hostname/URL. No hard-coded vendor fallback.
  try {
    // lazy — avoid circular import at module load
  } catch {
    /* ignore */
  }
  const env = process.env.MAILNOTMILK_START_URL;
  if (env) return env;
  const map = {
    chatgpt: "https://chatgpt.com/",
    deepseek: "https://chat.deepseek.com/",
    claude: "https://claude.ai/new",
    gemini: "https://gemini.google.com/app",
    copilot: "https://copilot.microsoft.com/",
  };
  if (map[site]) return map[site];
  if (site && /\./.test(site)) {
    return site.includes("://") ? site : `https://${site}`;
  }
  throw new Error(
    `No start URL for site=${site}. Set MAILNOTMILK_START_URL or pass a hostname.`
  );
}

/**
 * @param {object} opts
 */
export async function runStack(opts = {}) {
  const site = opts.site || process.env.MAILNOTMILK_SITE || null;
  if (!site && !process.env.MAILNOTMILK_START_URL) {
    throw new Error(
      "Set --site / MAILNOTMILK_SITE (shortcut or hostname) or MAILNOTMILK_START_URL. No default vendor."
    );
  }
  const peer = opts.peer || process.env.MAILNOTMILK_PEER || "claude";
  const browserName =
    opts.browser || process.env.MAILNOTMILK_BROWSER || "chrome";
  const hubPort = Number(opts.hubPort || process.env.MAILNOTMILK_HUB_PORT || 7879);
  const waitMs = Number(opts.waitMs ?? 20000);
  const intervalMs = Number(opts.intervalMs ?? 8000);
  const loop = opts.loop !== false;
  const headless =
    opts.headless === undefined
      ? process.env.MAILNOTMILK_HEADED !== "1"
      : Boolean(opts.headless);
  const openBrowser = Boolean(opts.openBrowser);
  const preferExtension = opts.preferExtension !== false;
  const useSession =
    opts.useSession !== false &&
    process.env.MAILNOTMILK_NO_SESSION !== "1" &&
    browserName !== "firefox";
  const cdpUrl =
    opts.cdpUrl ||
    (headless ? "http://127.0.0.1:9223" : "http://127.0.0.1:9222");
  const port = Number(new URL(cdpUrl).port || (headless ? 9223 : 9222));

  console.error(
    `mailnotmilk run: site=${site} peer=${peer} browser=${browserName}`
  );

  // Always ensure extension is registered (same as ./install.sh)
  let extInfo = null;
  if (preferExtension) {
    console.error("browser: ensuring Chrome extension is installed…");
    try {
      extInfo = installChromeExtension();
      console.error(extensionInstallHint(extInfo));
    } catch (err) {
      console.error(`browser: extension auto-install failed: ${err.message}`);
    }
  }

  const hubUrl = await ensureHub(hubPort);
  console.error(`hub (api only): ${hubUrl}`);

  let attached = false;
  const extDir = extInfo?.extDir || extensionDir();

  if (preferExtension) {
    let st = await waitForExtension({ timeoutMs: Number(opts.extWaitMs || 8000) });
    if (!(st.connected || st.lastHello)) {
      // Extension not talking yet — launch Chrome with --load-extension now
      try {
        const wantWin = isWsl() && opts.wslWindows !== false;
        const winBr = wantWin ? pickWindowsBrowser(opts.windowsBrowser) : null;
        if (winBr) {
          const staged = stageExtensionForWindows(extDir);
          console.error(
            `browser: WSL → using Windows ${winBr.label}` +
              `${winBr.running ? " (running, signed in)" : ""}; extension staged at ${staged.winPath}`
          );
          const r = launchWindowsBrowserWithExtension(winBr, staged.winPath, {
            url: siteHomeUrl(site),
            restart: Boolean(opts.restartBrowser),
          });
          if (!r.ok) console.error(`browser: ${r.reason}`);
          else
            console.error(
              "browser: if the extension stays silent, Chrome/Edge disabled it as an unpacked extension " +
                "(Chrome 139+ removed --load-extension; Edge needs Developer mode). Open " +
                `${winBr.id === "edge" ? "edge" : "chrome"}://extensions, turn on Developer mode, ` +
                `then Load unpacked / enable it once: ${staged.winPath}`
            );
        } else {
          launchChromeWithExtension(extDir, {
            url: siteHomeUrl(site),
            chromeBin: extInfo?.chromeBin || null,
          });
        }
        console.error(
          "browser: waiting for extension hello (open any AI tab; click Use this tab if needed)…"
        );
        st = await waitForExtension({
          timeoutMs: Number(opts.extWaitMsAfterLaunch || 20000),
        });
      } catch (err) {
        console.error(`browser: could not launch Chrome with extension: ${err.message}`);
      }
    }

    if (st.connected || st.lastHello) {
      console.error(
        "browser: Chrome extension connected — driving your normal tabs (any site)"
      );
      await browser.browserConnect({ mode: "extension" });
      attached = true;
    } else {
      console.error(
        "browser: extension still silent — fully quit Chrome and reopen via your shortcut, then retry ./run.sh"
      );
    }
  }

  // WSL: reuse the user's signed-in Windows browser by cloning its profile into a
  // debuggable dir (default on in WSL; opt out with --no-clone-profile).
  if (!attached && isWsl() && opts.wslWindows !== false && opts.cloneProfile !== false) {
    try {
      const winBr = pickWindowsBrowser(opts.windowsBrowser);
      if (winBr?.userData) {
        if (winBr.running) {
          if (!opts.restartBrowser) {
            console.error(`browser: ${winBr.label} is open; re-run with --restart-browser to clone its signed-in profile`);
          } else {
            const { execFileSync } = await import("node:child_process");
            execFileSync("taskkill.exe", ["/IM", winBr.proc, "/F"], { stdio: "ignore" });
            await new Promise((r) => setTimeout(r, 2000));
          }
        }
        if (!winBr.running || opts.restartBrowser) {
          const c = cloneSignedInProfile(winBr, { force: Boolean(opts.recloneProfile) });
          const l = launchClonedBrowserCdp(winBr, { port: 9222, url: siteHomeUrl(site) });
          console.error(`browser: WSL → ${winBr.label} on cloned signed-in profile (${c.reused ? "reused" : "copied"}), CDP ${l.cdpUrl}`);
          if (await waitForCdp(l.cdpUrl)) {
            await browser.browserConnect({ browser: "chrome", mode: "cdp", cdpUrl: l.cdpUrl, headless: false });
            attached = true;
          } else {
            console.error("browser: CDP port not reachable from WSL (needs WSL localhost forwarding / mirrored networking)");
          }
        }
      }
    } catch (err) {
      console.error(`browser: profile clone failed: ${err.message}`);
    }
  }

  if (!attached && useSession) {
    const sess = await ensureChromeCdp({
      cdpUrl,
      port,
      startIfMissing: opts.startChrome !== false,
      openUrl: siteHomeUrl(site),
      headless,
    });
    if (sess.ok) {
      console.error(
        `browser: CDP ${sess.cdpUrl || cdpUrl}` +
          (sess.started ? " (started)" : "") +
          (headless ? " [--headless=new]" : " [headed]")
      );
      await browser.browserConnect({
        browser: "chrome",
        mode: "cdp",
        cdpUrl: sess.cdpUrl || cdpUrl,
        headless,
      });
      attached = true;
    }
  }

  if (!attached) {
    console.error(
      `browser: Playwright fallback (${headless ? "headless" : "headed"})`
    );
    await browser.browserConnect({
      browser: browserName === "firefox" ? "firefox" : "chrome",
      mode: "launch",
      headless,
    });
  }

  const status = browser.browserStatus();
  const alreadyOnSite =
    status.url &&
    ((site === "chatgpt" && /chatgpt\.com|chat\.openai\.com/i.test(status.url)) ||
      (site === "deepseek" && /deepseek\.com/i.test(status.url)) ||
      (site === "gemini" && /gemini\.google\.com/i.test(status.url)));
  if (!alreadyOnSite) {
    await browser.browserOpenAi({ site });
  } else {
    console.error(`browser: already on ${status.url}`);
  }

  if (openBrowser) {
    await openUrl(hubUrl).catch(() => {});
  }

  let chatId = opts.chatId || null;
  const tick = async () => {
    const result = await relayTick({
      chatId,
      site,
      peer,
      waitPeerMs: waitMs,
      sendPeerReplyToBrowser: true,
      title: `Browser ${site} ↔ ${peer}`,
    });
    chatId = result.chat?.id || chatId;
    if (result.invite?.pasteForPeer) {
      console.error("\n—— PASTE INTO PEER AGENT (or use mailnotmilk MCP join_chat) ——\n");
      console.error(result.invite.pasteForPeer);
      console.error("");
    }
    console.log(
      JSON.stringify(
        {
          chatId,
          extracted: result.extracted,
          forwardedId: result.forwarded?.id || null,
          peerReplyId: result.peerReply?.id || null,
          hub: hubUrl,
          browser: browser.browserStatus(),
        },
        null,
        2
      )
    );
    return result;
  };

  const first = await tick();
  if (!loop) {
    await browser.browserDisconnect();
    return { hubUrl, chatId, first };
  }

  console.error(`relay loop running (every ${intervalMs}ms). ctrl-c to stop.`);
  const ac = new AbortController();
  const onSig = () => ac.abort();
  process.on("SIGINT", onSig);
  process.on("SIGTERM", onSig);

  while (!ac.signal.aborted) {
    await new Promise((r) => setTimeout(r, intervalMs));
    if (ac.signal.aborted) break;
    try {
      await tick();
    } catch (err) {
      console.error(`relay tick error: ${err.message}`);
    }
  }

  process.off("SIGINT", onSig);
  process.off("SIGTERM", onSig);
  await browser.browserDisconnect().catch(() => {});
  return { hubUrl, chatId };
}
