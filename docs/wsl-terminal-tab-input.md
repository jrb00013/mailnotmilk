# Typing into another terminal tab from WSL (Windows Terminal)

Use case: you run several interactive agent sessions (Claude Code, Codex, etc.) in separate
Windows Terminal tabs on a WSL machine, you are away from the keyboard, and one session needs
a single slash command (for example `/rc`) typed at its prompt.

This is for **your own machine and your own sessions**. It sends real keystrokes, so it only
works while Windows is unlocked and it types into whatever is in front. The script therefore
refuses to type unless every check passes.

## Why the obvious routes fail

| Route | Result |
|---|---|
| `echo ... > /dev/pts/N` | Prints on that terminal's screen. It never reaches the program's input. |
| `TIOCSTI` ioctl (push characters into a tty's input queue) | Disabled by default on Linux 6.2+ (`/proc/sys/dev/tty/legacy_tiocsti` = `0`). Re-enabling it needs root and lets any local program type into any of your terminals. **Do not.** |
| `tmux send-keys` / `screen -X stuff` | Only if the session was started inside tmux or screen. |
| Peer-to-peer messaging between agent sessions | Arrives as a message in the transcript, not as input at the prompt. A slash command in it is just text. |
| Keystrokes from the **Windows** side | Works. Windows Terminal is a normal Windows app with a UI Automation tree. |

## How it works

`scripts/wt-send-to-tab.ps1` (called from WSL by `scripts/wt-send.sh`):

1. Enumerates Windows Terminal windows (`CASCADIA_HOSTING_WINDOW_CLASS`) and their tab items
   with UI Automation.
2. Keeps tabs whose title **contains** the text you pass. Zero matches exits `2`; more than one
   exits `3` and lists them. It never guesses.
3. Selects the tab through `SelectionItemPattern` and checks `IsSelected` (else exit `4`).
4. Restores the window, calls `SetForegroundWindow`, and checks the foreground window is that
   window (else exit `5`: locked screen or focus stolen).
5. Only then sends keys with `SendKeys.SendWait`, escaping SendKeys' special characters
   (`+ ^ % ~ ( ) { } [ ]`), then Enter unless `-NoEnter`.

`--dry-run` stops after step 2 and changes nothing. `--list` prints every tab title.

## Usage (from WSL)

```bash
scripts/wt-send.sh --list                          # see tab titles
scripts/wt-send.sh -t "my session" -x "/rc" --dry-run
scripts/wt-send.sh -t "my session" -x "/rc"        # types /rc + Enter
scripts/wt-send.sh -t "my session" -x "yes" --no-enter
```

Or directly from PowerShell: `./wt-send-to-tab.ps1 -TabName "my session" -Text "/rc" -DryRun`.

## Finding which tab belongs to which session

Claude Code sets the tab title to the session name. The live session records are in
`~/.claude/sessions/<pid>.json` (fields `name`, `status`, `cwd`); the pid's terminal is
`readlink /proc/<pid>/fd/0` (a `/dev/pts/N`). Use the session `name` as `-t`. Do not read the
neighbouring `.key` files.

## Limits and safety

- The screen must be unlocked and the machine awake, or step 4 aborts.
- A one-time confirmation prompt (for example the first-ever "Enable Remote Control?") must be
  answered at the terminal. This script can type the answer, but read the screen first.
- It cannot tell a busy session from an idle one. Typing into a session mid-turn queues the
  text as its next input.
- Tab titles are not unique by design. If two sessions share a title, the script refuses.
- Nothing in this repo is specific to a user, machine, or session. Pass names at call time.
