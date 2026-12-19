#!/usr/bin/env bash
# language: Bash, file: scripts/muse-daemon.sh, runtime: macOS arm64, target: T-CapCut Rust Muse MCP Daemon
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.tcapcut.engine-rs"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
PORT="${TCAPCUT_MCP_PORT:-47890}"

resolve_bin() {
  for cand in \
    "/Applications/T-CapCut.app/Contents/Resources/native/bin/tcapcut-engine-rs" \
    "$ROOT_DIR/native/bin/tcapcut-engine-rs" \
    "$ROOT_DIR/native/tcapcut-engine-rs/target/release/tcapcut-engine-rs"; do
    if [ -x "$cand" ]; then
      echo "$cand"
      return 0
    fi
  done
  echo "Error: tcapcut-engine-rs binary not found. Run scripts/build-app.sh or cargo build --release first." >&2
  return 1
}

case "${1:-status}" in
  install)
    BIN="$(resolve_bin)"
    mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Application Support/T-CapCut/logs"
    "$BIN" daemon plist --port "$PORT" > "$PLIST_PATH"
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    for _ in 1 2 3 4 5; do
      launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break
      sleep 0.3
    done
    launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
    launchctl kickstart -k "gui/$(id -u)/$LABEL"
    echo "Installed & started $LABEL on port $PORT ($BIN)"
    ;;
  uninstall)
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    rm -f "$PLIST_PATH"
    echo "Stopped & removed $LABEL"
    ;;
  status)
    BIN="$(resolve_bin)"
    "$BIN" daemon status --port "$PORT"
    ;;
  test-muse)
    TOKEN_FILE="$HOME/Library/Application Support/T-CapCut/security/.mcp-remote-token"
    if [ ! -f "$TOKEN_FILE" ]; then
      echo "Token file missing: $TOKEN_FILE (start engine once first)" >&2
      exit 1
    fi
    TOK="$(tr -d '[:space:]' < "$TOKEN_FILE")"
    curl -fsS -X POST "http://127.0.0.1:${PORT}/muse/mcp" \
      -H "Content-Type: application/json" \
      -H "Authorization: Bearer ${TOK}" \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | head -c 400
    echo ""
    ;;
  *)
    echo "Usage: $0 {install|uninstall|status|test-muse}" >&2
    exit 1
    ;;
esac
