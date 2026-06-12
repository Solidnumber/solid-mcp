#!/bin/bash
# Build the Claude Desktop MCPB bundle (solid-mcp-<version>.mcpb).
#
# Stages the npm-published file surface (package.json "files" whitelist)
# plus manifest.json + icon.png into a temp dir, installs production
# dependencies, and packs with @anthropic-ai/mcpb. Output lands in dist/.
#
# Usage: ./scripts/build-mcpb.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VERSION=$(node -p "require('$REPO_DIR/package.json').version")
BUILD_DIR=$(mktemp -d /tmp/solid-mcpb-build.XXXXXX)
OUT_DIR="$REPO_DIR/dist"
OUT_FILE="$OUT_DIR/solid-mcp-$VERSION.mcpb"

trap 'rm -rf "$BUILD_DIR"' EXIT

mkdir -p "$BUILD_DIR/src/lib" "$OUT_DIR"
cd "$REPO_DIR"
cp manifest.json icon.png package.json package-lock.json generated-tools.json README.md LICENSE "$BUILD_DIR/"
cp src/comprehensive-index.js src/agent-verb-bridge.js src/cli-verb-tools.js \
   src/customer-instance-tools.js src/docs-tools.js src/mcp-names.js \
   src/skb-tools.js src/vibe-tools.js "$BUILD_DIR/src/"
cp src/lib/outbound-headers.js "$BUILD_DIR/src/lib/"

cd "$BUILD_DIR"
npm ci --omit=dev --ignore-scripts >/dev/null

# Smoke: the staged server must answer the MCP initialize handshake.
SOLID_API_KEY=smoke node -e "
const c = require('child_process').spawn('node', ['src/comprehensive-index.js']);
let out = '';
c.stdout.on('data', d => out += d);
c.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'smoke',version:'1.0'}}}) + '\n');
setTimeout(() => {
  c.kill();
  if (!out.includes('serverInfo')) { console.error('FAIL: no initialize response'); process.exit(1); }
  console.log('smoke ok');
}, 3000);
"

npx -y @anthropic-ai/mcpb pack . "$OUT_FILE"
echo "Built: $OUT_FILE"
