#!/bin/bash
# Rebuild index.html and run every check. Stops at the first failure. Run from anywhere.
set -e
cd "$(dirname "$0")/.."
python3 build.py
node tests/engine_fuzz.js
node tests/simulate.js
python3 tests/browser_play.py
echo
echo "All checks passed."
