#!/bin/sh
# Starts the real server and checks who gets in. The tests in src/test run in
# the Workers runtime, so they cannot see problems of the Node adapter.
set -eu
port=${PORT:-3999}
start() {
  env "$@" PORT="$port" ${RUNNER:-bun} src/server.ts &
  pid=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    curl -fs "http://localhost:$port/health" >/dev/null 2>&1 && return
    sleep 0.5
  done
  exit 1
}
expect() {
  want=$1
  shift
  got=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$port/mcp" \
    -H 'Accept: application/json, text/event-stream' \
    -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$@")
  echo "expected $want, got $got: $*"
  [ "$got" = "$want" ]
}
trap 'kill "$pid" 2>/dev/null || true' EXIT

start AUTH_MODE=token MCP_AUTH_TOKEN=right
expect 401
expect 401 -H 'Authorization: Bearer wrong'
expect 200 -H 'Authorization: Bearer right'
kill "$pid"
wait "$pid" 2>/dev/null || true

start AUTH_MODE=none
expect 200
expect 403 -H 'Host: public.example'
