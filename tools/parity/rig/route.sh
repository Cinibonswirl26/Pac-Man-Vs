#!/bin/bash
# route.sh <dirs> <holds>: right after boot.sh, hold each direction on the handheld for the given number of frames,
# then release, take a screenshot and stop logging. dirs: 0 up, 1 right, 2 down, 3 left (as in shared/sim.js);
# holds: frames, e.g. from ../sim/plan.js. The first hold should cover the jingle and Ready (about 1,500 frames).
#   ./route.sh 3,2,3,2,1,2,3,2,1,0,3,0 1500,56,125,57,57,57,57,57,329,57,91,329
. "$(dirname "$0")/config.sh"; cd "$RIG"
D=(D_UP D_RIGHT D_DOWN D_LEFT); IFS=, read -ra dirs <<< "$1"; IFS=, read -ra holds <<< "$2"
for i in "${!dirs[@]}"; do ./c.sh "hold handheld ${D[${dirs[$i]}]}" "wait ${holds[$i]}" > /dev/null; done
./c.sh "hold handheld none" "snap route" "log off" > /dev/null
