#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

mkdir -p native/bin
swiftc -O \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker native/tcapcut-vision/Info.plist \
  native/tcapcut-vision/main.swift -o native/bin/tcapcut-vision

echo "==> [3/6] Compiling native Rust Engine & 24/7 Muse Remote MCP daemon..."
export PATH="$HOME/.cargo/bin:$PATH"

(cd "$ROOT_DIR/native/tcapcut-engine-rs" && cargo build --release)
cp "$ROOT_DIR/native/tcapcut-engine-rs/target/release/tcapcut-engine-rs" "$ROOT_DIR/native/bin/tcapcut-engine-rs"
chmod +x "$ROOT_DIR/native/bin/tcapcut-engine-rs"
