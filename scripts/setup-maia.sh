#!/usr/bin/env bash
# Installs Maia for Blindspot: builds Lc0 (CPU, Apple Accelerate) from its official source and downloads
# the Maia 1 weights (1100-1900) from the official CSSLab release. Everything goes into engines/ (git-ignored).
# Optional: without it Blindspot works as before, just without "% of players at your level" ranking.
set -euo pipefail
cd "$(dirname "$0")/.."
LC0_TAG=v0.32.1

python3 -m pip install --user meson ninja
export PATH="$PATH:$(python3 -m site --user-base)/bin"
mkdir -p engines/bin engines/maia
[ -d engines/lc0-src ] || git clone --depth 1 --branch "$LC0_TAG" https://github.com/LeelaChessZero/lc0.git engines/lc0-src

# Some Command Line Tools installs look for libc++ headers outside the SDK; point the build at the SDK's copy.
SDK=$(xcrun --show-sdk-path 2>/dev/null || true)
if [ -n "$SDK" ] && [ -d "$SDK/usr/include/c++/v1" ]; then export CXXFLAGS="${CXXFLAGS:-} -isystem $SDK/usr/include/c++/v1"; fi
(cd engines/lc0-src && ./build.sh release -Dgtest=false -Dmetal=disabled -Donnx=false -Dpython_bindings=false)
cp engines/lc0-src/build/release/lc0 engines/bin/lc0

for r in 1100 1200 1300 1400 1500 1600 1700 1800 1900; do
  [ -f "engines/maia/maia-$r.pb.gz" ] || curl -fL -o "engines/maia/maia-$r.pb.gz" "https://github.com/CSSLab/maia-chess/releases/download/v1.0/maia-$r.pb.gz"
done
echo "Maia ready: engines/bin/lc0 + $(ls engines/maia | wc -l | tr -d ' ') weight files"
