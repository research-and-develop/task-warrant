# Which ports are open on this server, one per line: "tcp 0.0.0.0:22 sshd". Only reads.
# The name comes from the system. "netstat" of Alpine would show a piece of the command line, where a password may stand.
ports() {
  if command -v ss >/dev/null 2>&1; then
    ss -H -lntup 2>/dev/null | awk '{ program = "?"; if (match($0, /\(\("[^"]+"/)) program = substr($0, RSTART + 3, RLENGTH - 4); print $1, $5, program }'
  elif command -v netstat >/dev/null 2>&1; then
    netstat -lntup 2>/dev/null | awk '$1 ~ /^(tcp|udp)/ { pid = 0; for (i = 5; i <= NF; i++) if ($i ~ /^[0-9]+\//) { pid = $i; sub(/\/.*/, "", pid); break } print $1, $4, pid }' |
      while read -r kind where pid; do echo "$kind $where $(cat "/proc/$pid/comm" 2>/dev/null || echo '?')"; done
  else return 1; fi
}
