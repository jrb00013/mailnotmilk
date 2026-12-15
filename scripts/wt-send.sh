#!/usr/bin/env bash
# Type text into one named Windows Terminal tab from WSL (wraps wt-send-to-tab.ps1).
# Nothing here is specific to any user, machine, or session name.
set -euo pipefail

usage() {
  cat <<USAGE
usage: wt-send.sh -t TAB_SUBSTRING -x TEXT [--no-enter] [--dry-run]
       wt-send.sh --list
  -t   substring of the tab title (must match exactly one tab)
  -x   text to type (then Enter, unless --no-enter)
  --dry-run   show the match, change nothing
  --list      print all Windows Terminal tab titles
Quote TEXT for bash; avoid double quotes inside it.
USAGE
}

tab="" text="" extra=()
while [ $# -gt 0 ]; do
  case "$1" in
    -t) tab="${2:?}"; shift 2 ;;
    -x) text="${2:?}"; shift 2 ;;
    --no-enter) extra+=(-NoEnter); shift ;;
    --dry-run)  extra+=(-DryRun);  shift ;;
    --list)     extra+=(-ListOnly); shift ;;
    -h|--help)  usage; exit 0 ;;
    *) usage >&2; exit 6 ;;
  esac
done

ps="$(command -v powershell.exe || true)"
[ -n "$ps" ] || { echo "powershell.exe not found: this needs WSL with Windows interop" >&2; exit 1; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$(wslpath -w "$here/wt-send-to-tab.ps1")"

args=(-NoProfile -ExecutionPolicy Bypass -File "$script")
[ -n "$tab" ]  && args+=(-TabName "$tab")
[ -n "$text" ] && args+=(-Text "$text")
exec "$ps" "${args[@]}" "${extra[@]}"
