#!/usr/bin/env bash
# twarrant: automatic-updates
# about: Let a server install its security updates by itself, once a day
# changes: installs updates from now on, which may restart a service for a moment. Never restarts the server
# login: ssh
# minutes: 15
# arg: do one-of apply undo
# file: server/updates.sh
# file: server/automatic-updates.sh

# Alpine doesn't mark which updates are for security. There it takes all for the version that is installed, and never
# moves to the next one. Where somebody has switched updates on already, nothing changes.

set -uo pipefail
there=$(cat server/updates.sh server/automatic-updates.sh | base64 | tr -d '\r\n')
ssh "$TWARRANT_TARGET" 'as=; [ "$(id -u)" = 0 ] || as="sudo -n"; $as sh -c "$(echo '"$there"' | base64 -d)" automatic-updates '"$ARG_DO" < /dev/null
