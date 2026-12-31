#!/usr/bin/env bash
# twarrant: broken-report
# about: Fails, to show how that looks
# changes: nothing
# secret: DB_PASSWORD

echo "login failed for backup:$DB_PASSWORD" >&2
exit 3
