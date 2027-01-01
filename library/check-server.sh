#!/usr/bin/env bash
# twarrant: check-server
# about: How safe a server is, in about 15 points. show=problems is the short form for many servers
# changes: nothing
# login: ssh
# minutes: 5
# arg: show one-of all problems
# file: server/people.sh
# file: server/ports.sh
# file: server/updates.sh
# file: server/check-server.sh

# It asks the programs what counts, not their files. What it can't find out is NOT SEEN, and never OK.
# It can't tell whether somebody is in there already: then the server itself could lie.

set -uo pipefail
{ echo "show=$ARG_SHOW"; cat server/people.sh server/ports.sh server/updates.sh server/check-server.sh; } | ssh "$TWARRANT_TARGET" 'as=; [ "$(id -u)" = 0 ] || ! sudo -n true 2>/dev/null || as="sudo -n"; $as timeout 240 sh -s'
