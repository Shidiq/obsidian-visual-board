#!/bin/sh
# Builds the spike plugin and copies it into the test vault only.
set -eu
cd "$(dirname "$0")/.."
dest="$HOME/Documents/VaultTest-VisualBoard/.obsidian/plugins/visual-board-spike"
mkdir -p "$dest"
npx tsc
npx esbuild spike/main.ts --bundle --external:obsidian --format=cjs --target=es2022 --outfile="$dest/main.js"
cp spike/manifest.json "$dest/manifest.json"
