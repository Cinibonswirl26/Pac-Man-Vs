#!/bin/bash
# boot.sh <name>: (re)start the emulator and the rig daemon, log every frame to $PARITY_WORK/log/<name>.jsonl, and
# drive the menus to a round of the Original stage: START, 4 PLAYERS, 7,000, Original stage, the roulette, then Start
# on the handheld. Returns at the start of the round (the jingle is playing). With only the first controller connected,
# players 2-4 are idle players' ghosts that never move: a clean setup for measuring Pac-Man alone.
. "$(dirname "$0")/config.sh"
NAME="${1:-boot}"; cd "$RIG"
pkill -f rigd.py; pkill -x dolphin-emu-nog; sleep 1; mkdir -p "$PARITY_WORK/log"; : > "$PARITY_WORK/rigd.out"
(nohup python3 rigd.py > "$PARITY_WORK/log/rigd.stderr" 2>&1 &)
until grep -q started "$PARITY_WORK/rigd.out"; do sleep 0.5; done
./c.sh "log $PARITY_WORK/log/$NAME.jsonl" > /dev/null
# frame waits count from the memory watch's start; the title needs about 1,500 frames
./c.sh "wait 1500" "tap pad1 START" "wait 200" "tap pad1 A" "wait 150" "tap pad1 A" "wait 150" "tap pad1 A" "wait 700" "snap roulette" "tap handheld START" > /dev/null
