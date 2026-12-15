# Changelog

## Unreleased

- **Docs + scripts: type into one named Windows Terminal tab from WSL.** New `scripts/wt-send.sh` and `scripts/wt-send-to-tab.ps1` select a tab by a title substring, require exactly one match, verify the tab is selected and its window is in the foreground, and only then send keystrokes (special characters escaped). `--dry-run` and `--list` change nothing. `docs/wsl-terminal-tab-input.md` explains why `/dev/pts` writes, `TIOCSTI`, and peer messages do not work, and why this does. No user, host, or session names are hardcoded.

- **Fix: ChatGPT Cloudflare / headless connect path.** `browser_connect` no longer falls back to a dead `extension` mode when the extension is offline. Auto mode is now: live extension → **start CDP Chrome if needed** → headed Playwright + system Chrome. Default `headless` is **false** (headless Chromium is what tripped Cloudflare). On CF while headless/launch, send/open/extract auto-recover via headed CDP Chrome. Clearer composer-missing errors when the guest UI is still loading.

- **Fix: the MCP server advertised version `1.5.0` while the package was `1.6.6`.** It was a hand-written literal, so it drifted as soon as the package was bumped. `src/version.js` now reads `package.json` once and every reporter uses it; a new test also pins the extension manifest to the same version so the two cannot drift again.
- **Hub request handling had no limits.** `/api/*` POSTs buffered unbounded bodies into memory, and a malformed JSON body was silently rewritten to `{ raw }`, which made a broken request look like an empty one. Bodies are now capped (default 1 MB, `MAILNOTMILK_MAX_BODY_BYTES` or `createHubServer({ maxBodyBytes })`), oversize requests get a 413, malformed JSON gets a 400, and stray errors carry their real status code. Extension long-poll/command `timeoutMs` is clamped to 1–120 s instead of trusting a query string. New `/healthz` (also `/health`) returns `{ ok, name, version, uptimeSeconds }`.

- **Fix: the hub chat page could be made to execute script.** The invite token is read from the query string and was inlined with `JSON.stringify`, which does not escape `<` — a value containing `</script>` closed the element and everything after it became markup. It is now embedded with a `<`/`>`/`&`-escaping `scriptJson()`. The copy buttons also used an inline `onclick` interpolating the join URL inside single quotes; `escapeHtml` did not escape `'`, so a value could break out of the handler. Copy is now driven by `data-copy` attributes with a listener, `escapeHtml` covers `'`, and the live-refresh renderer escapes metadata as well as body text. 4 regression tests cover title, message body, query token, and the absence of inline handlers.

- **Fix: `search_messages` treated `%` and `_` as SQL LIKE wildcards.** Searching for `100%` returned every message containing `100`, and `file_name` matched `fileXname`. The query is now escaped and matched with `ESCAPE '\'`, so `%`, `_`, and `\` are literal; ordinary substring search is unchanged. 4 tests cover each metacharacter plus a plain query.

- **Fix: `mailnotmilk watch` silently dropped messages once there was more than one page of unread mail.** It polled a single 50-row page sorted by priority and remembered only the highest id from that page. With >50 unread, the same page was reprinted every tick and everything after it was never delivered — and because urgent messages sort first, a handful of them could starve all lower-priority mail indefinitely. `checkInbox` now accepts an `offset`, and watch pages through the whole unread set with a seen-id set (bounded at 10k), collects before acking so `--ack` does not shift the offset, and skips overlapping ticks. 4 tests cover >1 page, priority starvation, ack paging, and later arrivals.

## 1.6.6

- **Fix: the Chrome extension bridge never actually connected.** The extension's command queue lives in `ext-bridge.js`, and only the hub process ever touched it — the extension posts `/api/ext/hello` and long-polls `/api/ext/next` against the hub. But `run-stack`, `relay`, `browser` and the MCP server are separate processes that imported the same module, so each read its own *empty* copy. Module state does not cross a process boundary. Consequences: `./run.sh` always burned ~28s waiting for a hello that had already arrived, printed "extension still silent", and silently downgraded to CDP/Playwright — while the Chrome window it had just launched was already running the extension. Any extension command from those processes timed out after 60s. New `src/ext-client.js` reaches the queue over HTTP via a new hub endpoint `POST /api/ext/command`, which holds the request open until the extension answers. `ext-bridge.js` is now imported only by the hub that owns the state.
- **Fix: `list_tabs` returned a bare array while every caller read `.tabs`.** The mismatch made `currentUrl()` return `null` in extension mode, so the 1.6.3 "follow the tab" feature was inert — the relay kept the `--site` selectors for whatever you had navigated away from. The extension now returns `{ tabs }`, and the client normalises both shapes so an already-installed older extension still works.
- `browserStatus()` reads a cached extension status instead of issuing a request per field, so it stays synchronous for its existing callers; the cache is refreshed on `browser_connect`.
- `extStatus()` reports disconnected rather than throwing when the hub is down — that is exactly the case where callers should fall back to another browser, not crash.
- **Fix: `npm run lint` only checked one file.** `node --check src/*.js bin/*.js` parses a single file and treats the rest as arguments, so a syntax error anywhere but the first passed silently (verified: breaking `src/store.js` still exited 0). New `scripts/lint.mjs` checks all 48 files and reports every failure. `npm run lint` now also runs in CI, which previously ran tests only.
- Stop tracking `.mcp.json` and `.cursor/mcp.json`. `install.sh` regenerates them with the local absolute node path, so committing them shipped one contributor's `/home/<user>/…` into every other checkout. They are now gitignored and still written to disk locally.
- Extension manifest version tracks the package version (was pinned at `1.0.0`).
- 5 new tests in `tests/ext-client.test.js` run against a real hub in a child process. The failure mode was specifically cross-process, so an in-process test would have passed with the bug present — these fail if the client is reverted to reading local state.
- **Fix: `tests/inject.test.js` only passed on a machine with an X display.** "reports a clear reason when no injector is installed" asserted the reason matched `/no keystroke injector|windows matched/`, which omits the `no window title matched` branch. On a headless runner `xwininfo` is installed but reports no windows, so that branch was taken and the assertion failed — it had been passing only because development machines have a real display. The test now exercises `injectIntoWindow` directly (which is what it claims to test), and a second case pins the invariant that every refusal explains itself, for any window count. Verified by reproducing the CI failure against unmodified `main` with a stubbed `xwininfo`.

## 1.6.5

- **Fix: invite prompts hardcoded `agent_id="claude"`.** A chat created for any other peer (e.g. `claude-cutover`) produced a prompt that joined under the wrong id, so whoever was watching for the real peer never saw a message. The id now comes from the `peer` argument or the chat's own members, and any `claude-*` peer gets the Claude Code prompt.
- `mailnotmilk bootstrap <chatId> --title <regex>` types a join prompt into an already-running agent terminal via xdotool. `--window <id>` targets one explicitly, `--print` just emits the text. Ambiguous title matches are refused rather than typed into the wrong terminal.
- New `bootstrapPrompt` in the invite bundle: a single line (a newline would submit it half-written) that explains `join_chat` / `chat_history` / `chat_say` / `check_inbox`, the CLI fallback when MCP is not loaded, and which relay lines are echoes to ignore.

## 1.6.4

- **Fix: Firefox opened `http://automationcontrolled/` on every launch.** The Chromium-only `--disable-blink-features=AutomationControlled` switch was passed to both engines, and Firefox treats an unrecognised argument as a URL. Chromium keeps the flag; Firefox gets none.
- **Site is now detected from the URL each tick instead of pinned by `--site`.** Navigate the tab to any supported AI and the relay follows it, using that site's selectors. It only navigates when the current page is not a chat it recognises, so it no longer yanks the tab away from where you are.
- New `syncSiteFromUrl()` / `currentUrl()`; extension mode reads the live tab through `extListTabs`.

## 1.6.3

- **Fix: streamed replies were forwarded mid-generation and silently truncated.** The relay posted the first extraction whose text differed from the previous turn — true the moment streaming starts. A 6.6k-char reply was arriving as 703 chars, cut mid-sentence, with nothing to indicate it was incomplete. Completion is now a state machine (`createTurnSettler`) requiring both text quiescence *and* the page reporting not-generating; quiescence alone fires on any pause between tokens.
- Unknown generating state (extension mode has no stop button to read) is carried as its own value rather than collapsed into "not generating" — it demands a doubled quiet window instead. Treating unknown as negative would have reintroduced the bug in the one mode that cannot detect it.
- A capture that never settles is still forwarded, but annotated `_(relay: capture did not settle …)_`. Silent truncation was the worst property of the original bug.
- **Fix: a truncated post used to permanently suppress its own completed version.** Dedup matched on prefix overlap, and a partial shares a prefix with the finished answer. A strictly longer continuation of an existing post now counts as new.
- Assistant turns are no longer forwarded while a reply is actively streaming.
- **Site matching no longer hardcodes URLs.** Hostnames derive from each site's own `url` plus optional `aliases`; the duplicate `match` map, a second copy in `urlIncludesForSite`, and an inline tab-picker regex are gone. Subdomains match (`eu.chatgpt.com`), suffix lookalikes do not (`chatgpt.com.evil.test`).
- Any URL now works without a site entry: a `GENERIC` profile supplies message/composer/send/stop selectors, so unrecognised sites keep completion detection instead of silently losing it.
- User-defined sites via `~/.mailnotmilk/sites.json` — new chat UIs need no code change.
- 25 tests covering streaming completion, dedup, and URL matching (`tests/browser-sites.test.js`, `tests/relay-dedup.test.js`).

## 1.6.2

- `./run.sh` and `./install.sh --run` always (re)install the Chrome extension and launch Chrome with `--load-extension` if the extension has not said hello yet

## 1.6.1

- Relay forwards ChatGPT **assistant** turns into the chat (was extracted then dropped)
- Echo filter: do not re-post peer→browser injects as `## From browser (…) user`
- After typing into the browser, wait for a new assistant reply and forward it

## 1.6.0

- **Fix: Claude Code MCP install never took effect.** The server was written only to `~/.claude/settings.json`, which Claude Code does not read `mcpServers` from — so `join_chat`/`chat_say`/`check_inbox` never appeared in a session. Now writes `~/.claude.json` (the canonical user scope) as well.
- Config edits are merge-not-clobber: a parse error aborts instead of silently resetting the file to `{}`, and every rewritten config gets a `.bak`. Previously a malformed `~/.claude.json` or a project `.mcp.json` holding other servers could be wiped.
- Install output tells you how to verify: restart Claude Code, then `claude mcp list`.
- Chrome extension bridge: drive **any** AI tab from a normal Chrome shortcut (no `--remote-debugging-port`)
- Hub `/api/ext/*` long-poll command queue
- `mailnotmilk extension` prints Load unpacked path
- `./run.sh` prefers extension → CDP → Playwright

## 1.5.5

- Detect Cloudflare challenge; wait for “Verify you are human” instead of silently extracting 0 messages
- Use system Chrome (`channel: chrome`) + dedicated CDP profile `~/.mailnotmilk/chrome-cdp`
- Stronger ChatGPT message selectors

## 1.5.4

- Never ask the user to log in — auth is optional
- Default: attach/start the user's Chrome session via CDP (auto `--remote-debugging-port`)
- Removed "sign in once with --headed" messaging from docs/skills/MCP

## 1.5.3

- Default **headless** browser + **no hub UI** (`./run.sh` no longer pops windows)
- CDP / `--remote-debugging-port` is optional (`--cdp`); persistent profile is the default path
- MCP `browser_connect` defaults `headless: true`
- Docs/skills: terminal-first MCP UX

## 1.5.2

- Default **skip** `playwright install-deps` (broken apt PPAs no longer look like hard failures)
- Install writes `~/.local/bin/mailnotmilk` shim so `mailnotmilk` works after PATH refresh
- Hub always started via `node …/bin/mailnotmilk.js` (never bare PATH lookup)
- Clearer warning when relay is not CDP-attached to your real ChatGPT Chrome tab

## 1.5.1

- `./install.sh --run` installs then starts hub + relay
- `./run.sh` / `run.cmd` / `run.ps1` — hub + ChatGPT relay (CDP attach to Chrome `:9222` when available)
- Default site is `chatgpt`; auto-prints Claude paste prompt

## 1.5.0

- `./install.sh` / `install.cmd` / `install.ps1` **auto-install Playwright browsers** (no manual npm/npx step)
- Multiplatform: Linux native, Windows WSL, Windows native, macOS
- Chromium + Firefox + WebKit; Linux/WSL best-effort `install-deps`
- `--browsers-only`, `--skip-browsers`, `--with-deps`, `--skip-deps`

## 1.4.0

- Jayden-style `./install.sh install --tools all --skills --global-skills --target .`
- Skills: `mailnotmilk-bridge`, `browser-relay` → Cursor/Claude/OpenCode/Gemini/Copilot paths
- Chrome **and** Firefox Playwright tools: connect, open AI sites, extract, send, screenshot
- `relay_tick` + CLI `mailnotmilk relay` for browser AI ↔ coding agent loops
- Sites: chatgpt, deepseek, claude, gemini, copilot

## 1.3.0

- First-class **DeepSeek ↔ Claude Code** bridge (`bridge_to_claude`, `mailnotmilk bridge`)
- Claude-specific paste prompts (`pasteForPeer` / `claudePrompt`)
- Cursor install defaults `MAILNOTMILK_AGENT_ID=deepseek`
- Docs: [docs/deepseek-claude.md](docs/deepseek-claude.md)

## 1.2.0

- **Chat sessions** with invite tokens and shareable join links
- Local **HTTP hub** (`mailnotmilk hub`) — live thread UI + copy peer prompt
- MCP: `create_chat`, `join_chat`, `chat_link`, `chat_say`, `chat_history`, `list_chats`
- CLI: `chat new|link|join|say|log|ls|open`
- Explicit docs: raw `send` does **not** pop open Claude/Cursor

## 1.1.0

- Structured `post_handoff` / CLI `handoff`
- `post_turn` + CLI `turn` + hook helpers (`hooks`, `install --hooks`)
- Threads (`get_thread`), search, history, archive, mark unread
- @mentions in inbox routing
- Priority sorting (urgent → low)
- Reactions, room list / subscribe
- `watch` daemon, `board`, `stats`
- Attachments + tags on messages
- Schema migrations for existing DBs

## 1.0.0

- Initial release: MCP mailbox with SQLite WAL store
- Core tools: whoami, register, post, check, read, reply, list, status
- CLI + installers for major AI coding tools
