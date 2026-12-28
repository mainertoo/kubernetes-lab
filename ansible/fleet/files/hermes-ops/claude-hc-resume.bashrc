# ~/.claude/hooks/hc-resume-marker.sh notes the Claude session open in each Herdr
# terminal. Quitting Claude cleanly forgets it; a reboot or crash does not, so the
# shell Herdr restores in that terminal reopens the same conversation.
__hc_resume_dir="$HOME/.local/state/claude-hc-resume"
claude() {
  command claude "$@"; local rc=$?
  if [ $rc -eq 0 ] && [ -n "${HC_TERMINAL_ID:-}" ] && [ "$(systemctl is-system-running 2>/dev/null)" != stopping ]; then
    rm -f "$__hc_resume_dir/$HC_TERMINAL_ID"
  fi
  return $rc
}
if [[ $- == *i* ]] && [ -n "${HC_TERMINAL_ID:-}" ] && [ -z "${CLAUDECODE:-}" ] && [ -s "$__hc_resume_dir/$HC_TERMINAL_ID" ]; then
  IFS=$'\t' read -r __sid __cwd < "$__hc_resume_dir/$HC_TERMINAL_ID"
  if [ -n "$__sid" ]; then
    [ -d "$__cwd" ] && cd "$__cwd"
    echo "Reopening Claude session $__sid (Ctrl-C now to skip)"; sleep 2 && claude --resume "$__sid"
  fi
  unset __sid __cwd
fi
