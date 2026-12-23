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

On WSL, `mailnotmilk run` detects the Windows browser you are signed into (Chrome, Edge or Brave; running one wins), stages the extension at `C:\Users\<you>\.mailnotmilk\extension`, and launches it with `--load-extension`. Opt-in flags:

| Flag | Effect |
|------|--------|
| `--win-browser auto\|chrome\|edge\|brave` | Pick the Windows browser (env `MAILNOTMILK_WIN_BROWSER`) |
| `--restart-browser` | Close the running browser and reopen it with the extension, restoring tabs. Without it a running browser is left alone (it would ignore `--load-extension`); you get the one-time "Load unpacked" path instead |
| `--no-wsl-windows` | Ignore Windows browsers; use Linux Chrome/CDP |

Windows cookies are DPAPI-encrypted, so logins are reused by running the extension inside the real browser rather than copying cookies.
