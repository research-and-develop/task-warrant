#!/usr/bin/env bash
# twarrant: study-server
# about: What a server is and what runs on it, for an overview
# changes: nothing
# login: ssh
# minutes: 3
# file: server/ports.sh
# file: server/study-server.sh

# It reads names, versions and states. It never reads the environment or the command line of a program, a label, a line
# of a cron job or the content of a configuration file, because passwords stand there. The one exception are the names of
# the sites of nginx and Apache, and nothing else of those files is printed.

set -uo pipefail
# With sudo it sees more. Without, it says what it didn't see.
cat server/ports.sh server/study-server.sh | ssh "$TWARRANT_TARGET" 'as=; [ "$(id -u)" = 0 ] || ! sudo -n true 2>/dev/null || as="sudo -n"; $as timeout 120 sh -s'
