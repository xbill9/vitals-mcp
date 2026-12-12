#!/bin/sh
# Claude Code status line: the vitals server's one-line summary, or nothing if it is not running.
cat >/dev/null  # Claude Code sends session JSON on stdin; not needed here
curl -s -m 0.3 "http://127.0.0.1:${VITALS_PORT:-7342}/statusline" || echo "vitals: server not running"
