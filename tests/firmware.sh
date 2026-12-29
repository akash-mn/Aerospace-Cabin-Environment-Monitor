#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node tests/diagram.mjs
for branch in 2 3; do
  g++ -Itests/mock -DESP_ARDUINO_VERSION_MAJOR="$branch" -std=c++11 -Wall -Wextra tests/firmware.cpp -o "$out/test"
  mkdir -p "$out/examples"
  (cd "$out" && ./test private && ./test)
done
node --import tsx tests/replay.ts "$out/examples/replay.ndjson" "$out/examples/buttons.ndjson"
