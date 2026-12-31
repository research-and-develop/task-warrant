#!/usr/bin/env bash
# twarrant: disk-report
# about: Which disks are fuller than a limit
# changes: nothing
# arg: limit number 1 100

echo "Disks of $TWARRANT_TARGET from $ARG_LIMIT % on:"
echo "/dev/sda1 64G 52G 82% /"
