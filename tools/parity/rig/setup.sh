#!/bin/bash
# setup.sh <handheld BIOS>: make the emulator's user folder in $PARITY_WORK/user: one controller per ghost seat on
# input pipes, the emulated handheld in seat 4 (with the BIOS you supply), no audio, the memory watch list.
. "$(dirname "$0")/config.sh"
BIOS="$(realpath "${1:?usage: setup.sh /path/to/handheld-bios.bin}")"
U="$PARITY_WORK/user"; mkdir -p "$U/Config" "$U/MemoryWatcher" "$U/Pipes" "$PARITY_WORK/log"
cat > "$U/Config/Dolphin.ini" <<INI
[Core]
SIDevice0 = 6
SIDevice1 = 0
SIDevice2 = 0
SIDevice3 = 13
CPUThread = True
[GBA]
BIOS = $BIOS
[DSP]
Backend = No Audio Output
DSPThread = False
[Interface]
ConfirmStop = False
[Display]
RenderToMain = True
[Analytics]
Enabled = False
PermissionAsked = True
INI
pad() { printf '[%s]\nDevice = Pipe/0/%s\n' "$1" "$2"; for b in A B X Y Z START; do printf 'Buttons/%s = `Button %s`\n' "${b/START/Start}" "$b"; done
        for d in Up Down Left Right; do D=$(echo $d | tr a-z A-Z); printf 'Main Stick/%s = `Button D_%s`\nD-Pad/%s = `Button D_%s`\n' $d $D $d $D; done; }
{ pad GCPad1 pad1; pad GCPad2 pad2; pad GCPad3 pad3; } > "$U/Config/GCPadNew.ini"
{ printf '[GBA4]\nDevice = Pipe/0/handheld\n'; for b in A B L R START; do printf 'Buttons/%s = `Button %s`\n' "${b/START/Start}" "$b"; done
  printf 'Buttons/Select = `Button Z`\n'; for d in Up Down Left Right; do printf 'D-Pad/%s = `Button D_%s`\n' $d $(echo $d | tr a-z A-Z); done; } > "$U/Config/GBA.ini"
cp "$RIG/Locations.txt" "$U/MemoryWatcher/Locations.txt"
for p in pad1 pad2 pad3 handheld; do [ -p "$U/Pipes/$p" ] || mkfifo "$U/Pipes/$p"; done
ln -sfn "$U" "$PARITY_USER"
echo "user folder ready: $U (linked from $PARITY_USER)"
