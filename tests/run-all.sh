#!/usr/bin/env bash
# Run the whole Kargo test suite: Python contract tests + every JS test.
# Exit code is non-zero if anything fails. Run from the repo root:
#   bash tests/run-all.sh
set -u
cd "$(dirname "$0")/.." || exit 1
fail=0

echo "== Python =="
python3 -B -m unittest discover -s tests -p 'test_*.py' || fail=1

echo "== JavaScript =="
for f in tests/*.test.js tests/*.test.mjs; do
  if node "$f" >/dev/null 2>&1; then
    echo "PASS $f"
  else
    echo "FAIL $f"
    node "$f" 2>&1 | grep -m1 -E "AssertionError|Error:" | cut -c1-200
    fail=1
  fi
done

if [ "$fail" -eq 0 ]; then echo "ALL TESTS PASSED"; else echo "SOME TESTS FAILED"; fi
exit "$fail"
