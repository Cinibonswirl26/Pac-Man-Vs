#!/bin/bash
# build.sh: build the emulator used for parity checks into $PARITY_WORK/emulator, headless (no Qt), with
# ramdump.patch applied (a RAM snapshot on request; see the README). Safe to run again: it skips what is done.
# Tested on Ubuntu 24.04 (a cloud container); the first build takes a while.
set -e
. "$(dirname "$0")/../rig/config.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"; E="$PARITY_WORK/emulator"; VERSION=2609b
mkdir -p "$PARITY_WORK"
if [ "$(id -u)" = 0 ] && command -v apt-get >/dev/null; then
  apt-get update -q >/dev/null
  apt-get install -y -q cmake ninja-build g++ git pkg-config libx11-dev libxi-dev libxrandr-dev libgl-dev libegl-dev \
    libevdev-dev libudev-dev libpulse-dev libasound2-dev libxxf86vm-dev xvfb x11-apps imagemagick python3 >/dev/null
fi
if [ ! -d "$E/.git" ]; then
  git clone -q --depth 1 --branch "$VERSION" https://github.com/dolphin-emu/dolphin.git "$E"
  git -C "$E" submodule update --init --depth 1 --jobs 8 -q
  git -C "$E" submodule update --init --recursive --depth 1 --jobs 8 -q Externals/cubeb Externals/mGBA   # the handheld core
fi
if git -C "$E" apply --reverse --check "$HERE/ramdump.patch" 2>/dev/null; then echo "patch already applied"
else git -C "$E" apply "$HERE/ramdump.patch"; fi
[ -f "$E/out/build.ninja" ] || cmake -S "$E" -B "$E/out" -G Ninja -DCMAKE_BUILD_TYPE=Release -DENABLE_QT=OFF -DENABLE_NOGUI=ON \
  -DENABLE_TESTS=OFF -DENABLE_VULKAN=OFF -DENABLE_ANALYTICS=OFF -DUSE_DISCORD_PRESENCE=OFF -DENABLE_AUTOUPDATE=OFF \
  -DUSE_RETRO_ACHIEVEMENTS=OFF > "$PARITY_WORK/cmake.log"
ninja -C "$E/out" -j"$(nproc)" dolphin-emu-nogui
echo "built: $E/out/Binaries/dolphin-emu-nogui"
