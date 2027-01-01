#!/usr/bin/env bash
# twarrant: secure-logins
# about: Let people log in to a server only with a key and no longer with a password, without locking anybody out
# changes: who can log in over SSH. Takes itself back when a second login fails
# login: ssh
# minutes: 5
# arg: do one-of apply undo
# arg: root one-of with-key never
# file: server/people.sh
# file: server/secure-logins.sh

# "root" is for "apply": whether root may still log in with a key. It never allows more than before.
# server/secure-logins.sh makes the change on the server and waits there for "keep". Without it, everything goes back: also when
# this script is stopped, or the network is gone.

set -uo pipefail
# The server may hang up first. What it said then still has to be shown.
trap '' PIPE

there=$(cat server/people.sh server/secure-logins.sh | base64 | tr -d '\r\n')
as_root='as=; [ "$(id -u)" = 0 ] || as="sudo -n"'
coproc SERVER { ssh "$TWARRANT_TARGET" "$as_root; \$as sh -c \"\$(echo $there | base64 -d)\" secure-logins $ARG_DO $ARG_ROOT \"\$(id -un)\""; }
pid=$SERVER_PID
exec 8<&"${SERVER[0]}" 9>&"${SERVER[1]}"
eval "exec ${SERVER[1]}>&-"

# Without a key the server only says what it would take, and refuses. That also shows that the new settings count already.
takes_only_keys() {
  local said
  said=$(ssh -o PubkeyAuthentication=no "$TWARRANT_TARGET" true 2>&1 < /dev/null)
  [[ $said =~ \(.*publickey.*\) && ! $said =~ password|keyboard-interactive ]]
}

# A second login, while the first one is still open. Just after the change the server may refuse for a moment, or still
# have the old settings. It waits for 60 seconds, so this has to end before.
can_log_in() {
  local end=$((SECONDS + 30))
  while [ "$SECONDS" -lt "$end" ]; do
    if ! said=$(ssh "$TWARRANT_TARGET" true 2>&1 < /dev/null); then :
    elif [ "$ARG_DO" = apply ] && ! takes_only_keys; then said='the server still takes passwords'
    else return 0; fi
    # It has given up already, and said why.
    kill -0 "$pid" 2>/dev/null || return 1
    sleep 1
  done
  return 1
}

while IFS= read -r line <&8; do
  if [ "$line" != 'PROVE IT' ]; then
    printf '%s\n' "$line"
  elif can_log_in; then
    echo 'Proved with a second login.'
    echo keep >&9
    exec 9>&-
  else
    echo "The second login did not prove it: $said"
    exec 9>&-
  fi
done
wait "$pid"
