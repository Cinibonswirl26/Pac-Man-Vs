#!/bin/bash
# c.sh "cmd1" "cmd2" ... : send commands to the rig daemon (rigd.py) and wait for each to be acknowledged.
. "$(dirname "$0")/config.sh"
OUT="$PARITY_WORK/rigd.out"
for c in "$@"; do
  n=$(wc -l < "$OUT"); echo "$c" > "$PARITY_WORK/cmd"
  for i in $(seq 1 600); do [ $(wc -l < "$OUT") -gt $n ] && break; sleep 0.1; done
  tail -n +$((n+1)) "$OUT" | cut -c1-400
done
