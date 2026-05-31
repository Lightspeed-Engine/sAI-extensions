#!/usr/bin/env bash
# Import shared SAI extension core into one extension at build/package time.
#
# This keeps every VSIX self-contained while preserving one upstream source for
# shared UI, xterm wiring, Braid clients, telemetry, and agent inspectors.

set -euo pipefail

usage() {
  echo "usage: scripts/pull-core.sh <extension-dir>" >&2
  echo "  SAI_CORE may point at an external shared core; otherwise ./core is used." >&2
}

if [ "${1:-}" = "" ]; then
  usage
  exit 2
fi

CALLER="$(pwd)"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$1"
if [ "${TARGET#/}" = "$TARGET" ]; then
  TARGET="$CALLER/$TARGET"
fi

if [ ! -d "$TARGET" ]; then
  echo "pull-core: target extension directory does not exist: $TARGET" >&2
  exit 1
fi

CORE="${SAI_CORE:-$ROOT/core}"
if [ ! -d "$CORE/src" ]; then
  echo "pull-core: core source directory not found: $CORE/src" >&2
  exit 1
fi

if [ ! -f "$CORE/package.json" ]; then
  echo "pull-core: core package.json not found: $CORE/package.json" >&2
  exit 1
fi

echo "pull-core: compiling shared core at $CORE"
(cd "$CORE" && npm run compile)

DEST="$TARGET/node_modules/@sai/core"
if [ -L "$DEST" ]; then
  rm "$DEST"
elif [ -d "$DEST" ]; then
  rm -rf "$DEST"
fi
mkdir -p "$DEST/out"

cp "$CORE/package.json" "$DEST/package.json"
cp -R "$CORE/out/." "$DEST/out/"

if [ -d "$CORE/braid" ]; then
  rm -rf "$DEST/braid"
  cp -R "$CORE/braid" "$DEST/braid"
fi

if [ -d "$CORE/ui/xterm-bundle" ]; then
  mkdir -p "$TARGET/media/xterm"
  cp "$CORE/ui/xterm-bundle/xterm.js" "$TARGET/media/xterm/xterm.js"
  cp "$CORE/ui/xterm-bundle/xterm.css" "$TARGET/media/xterm/xterm.css"
  cp "$CORE/ui/xterm-bundle/xterm-addon-fit.js" "$TARGET/media/xterm/xterm-addon-fit.js"
fi

echo "pull-core: imported shared core from $CORE into $DEST"
