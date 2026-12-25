#!/bin/zsh
# Double-click to play. Close this window to stop.
cd "${0:A:h}" || exit 1
if curl -s -o /dev/null --max-time 1 http://localhost:5178/; then open http://localhost:5178; exit 0; fi
( for i in {1..40}; do curl -s -o /dev/null --max-time 1 http://localhost:5178/ && open http://localhost:5178 && break; sleep 0.25; done ) &
exec python3 -I server.py 5178
