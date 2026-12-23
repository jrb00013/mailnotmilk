# mailnotmilk


Bridge **any browser AI** (ChatGPT, DeepSeek web, Gemini, Copilot, Claude.ai) with **Claude Code / Cursor / OpenCode** — MCP mailbox + Chrome/Firefox automation 

## Install 

**Linux / macOS / WSL**
```bash
./install.sh              # MCP + skills + browsers + auto Chrome extension
./run.sh                  # after one Chrome restart — any AI site
./run.sh --site deepseek --peer claude
```

**Windows native**
```bat
install.cmd
install.cmd --run
run.cmd
```
```powershell
.\install.ps1 --run
.\run.ps1 --site chatgpt
```

Install **automatically**:
- MCP into Cursor / Claude Code / OpenCode / …
- Skills (`mailnotmilk-bridge`, `browser-relay`) project + user-level
- **Playwright + Chromium / Firefox / WebKit** (no manual `npx playwright install`)

| Platform | Entrypoint | Browsers |
|----------|------------|----------|
| Linux native | `./install.sh` | chromium, firefox, webkit + `install-deps` (best-effort) |
| Windows WSL | `./install.sh` | same (+ WSLg note for headed UI) |
| macOS | `./install.sh` | chromium, firefox, webkit |
| Windows native | `install.cmd` / `install.ps1` | chromium, firefox, webkit |

Skip browsers: `--skip-browsers`. Browsers only: `mailnotmilk install --browsers-only`.
Skip OS libs: `--skip-deps`. Force OS libs: `--with-deps`.

## Browser AI ↔ coding agent

```bash
mailnotmilk hub &
mailnotmilk relay --site deepseek --peer claude --browser chrome --wait 20000
# or firefox: --browser firefox
```

Flow:

1. Playwright opens DeepSeek/ChatGPT/… (Chrome or Firefox)
2. Extracts chat turns from the page
3. Forwards into a mailnotmilk chat for Claude/Cursor/OpenCode
4. When the coding agent replies, types it back into the browser composer

MCP tools: `browser_connect`, `browser_open_ai`, `browser_extract_messages`, `browser_send_message`, `relay_tick`, plus the chat/bridge tools.

Skills installed: `mailnotmilk-bridge`, `browser-relay`.

## DeepSeek-in-Cursor → Claude Code (paste)

Still works when the “browser” is Cursor itself:

```bash
mailnotmilk bridge -t "fix auth" -m "help me" --open
```

Paste the block into Claude Code.

## License

MIT

## WSL: drive your signed-in Windows browser

On WSL, `mailnotmilk run` detects the Windows browser you are signed into (Chrome, Edge or Brave; running one wins). Chrome 139+ ignores `--load-extension` and refuses `--remote-debugging-port` on the default profile, so the default path is:

1. Copy your profile (Local State + `Default`, no caches) to `C:\Users\<you>\.mailnotmilk\browser-profile`. The browser must be closed for this, hence `--restart-browser`.
2. Launch the browser on that copy with a debugging port (9222).
3. Attach over CDP and drive the site.

Edge/Brave loaded with the staged extension (`C:\Users\<you>\.mailnotmilk\extension`) is the fallback; Edge disables unpacked extensions until Developer mode is on.

| Flag | Effect |
|------|--------|
| `--win-browser auto\|chrome\|edge\|brave` | Pick the Windows browser (env `MAILNOTMILK_WIN_BROWSER`) |
| `--restart-browser` | Close the running browser (tabs restored on next start) so the profile can be copied |
| `--no-clone-profile` | Skip the profile copy; use the extension path only |
| `--reclone-profile` | Re-copy the profile (refreshes the login) |
| `--no-wsl-windows` | Ignore Windows browsers; use Linux Chrome/CDP |

Known limit: in WSL2 NAT networking, `127.0.0.1:9222` on Windows is not reachable from WSL (`localhostForwarding` only goes the other way). Use `networkingMode=mirrored` in `.wslconfig`, or relay the port. Tested 12/23: profile copy and Windows-side CDP work; the WSL-side connection needs one of those.

Windows cookies are DPAPI-encrypted, so logins are reused by copying the profile on the same Windows user, never by decrypting cookies from Linux.
