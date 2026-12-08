#!/usr/bin/env bash
# SessionStart (cloud sessions only): install the npm dependencies the tests need (ws for the server tests) when a
# fresh container has none. Does nothing on your own computer. Never blocks the session.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "$(dirname "$0")/../.." || exit 0
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund --silent >/dev/null 2>&1 || echo "[session-setup] npm install failed; run it by hand" >&2
fi
exit 0
