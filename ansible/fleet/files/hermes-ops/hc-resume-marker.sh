#!/usr/bin/env bash
# Claude Code SessionStart hook (hermes-ops), installed by hermes_ops_vm.yml. Records which Claude session is
# open in which Herdr terminal, in ~/.local/state/claude-hc-resume/<terminal id>.
# After a reboot Herdr restores each kept terminal as a plain shell; the block
# hermes_ops_vm.yml puts at the end of ~/.bashrc reads this file and runs `claude --resume <id>`.
# Fires on startup, resume, /clear and compact, so the id is always current.
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
# Only the terminal's own Claude: skip a Claude started by another Claude
# (claude -p in a script, a subagent CLI), which inherits HC_TERMINAL_ID.
n=0; pid=$PPID
while [ "${pid:-0}" -gt 1 ]; do
  [ "$(cat /proc/$pid/comm 2>/dev/null)" = claude ] && n=$((n+1))
  pid=$(awk '{print $4}' /proc/$pid/stat 2>/dev/null)
done
[ "$n" -le 1 ] || exit 0
in=$(cat)
sid=$(printf '%s' "$in" | jq -r '.session_id // empty')
cwd=$(printf '%s' "$in" | jq -r '.cwd // empty')
[ -n "$sid" ] || exit 0
d="$HOME/.local/state/claude-hc-resume"; mkdir -p "$d"
printf '%s\t%s\n' "$sid" "${cwd:-$PWD}" > "$d/$HC_TERMINAL_ID.tmp" && mv "$d/$HC_TERMINAL_ID.tmp" "$d/$HC_TERMINAL_ID"
exit 0
