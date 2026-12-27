#!/bin/bash
# run.sh <entry.ts> [args...] : bundle an entry from source and run it in node under Xvfb, with no browser.
# CC_OFFSCREEN: a directory whose node_modules holds gl, jsdom and pngjs (see README.md). W, H: picture size.
set -e
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../.." && pwd); deps=${CC_OFFSCREEN:?set CC_OFFSCREEN (README.md)}
entry=$(realpath "$1"); shift
out=$(mktemp -d "$deps/.run-XXXXXX"); trap 'rm -r "$out"' EXIT
NODE_PATH=$repo/node_modules "$repo/node_modules/.bin/esbuild" "$entry" --bundle --splitting --platform=node --format=esm --conditions=source --external:gl --external:jsdom --external:pngjs --outdir="$out" --entry-names=main --out-extension:.js=.mjs --log-level=error
xvfb-run -a node "$out/main.mjs" "$@"
