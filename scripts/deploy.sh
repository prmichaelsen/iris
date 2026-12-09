#!/usr/bin/env bash
# deploy.sh — build, deploy, and verify iris.
#
# Usage:
#   bash scripts/deploy.sh
#
# What it does:
#   1. Derives BUILD_ID from the current git commit short-hash.
#   2. Runs `vite build` (client SPA into dist/).
#   3. Runs `wrangler deploy` with --define IRIS_BUILD_ID injected so
#      every Worker bundle carries the build ID at compile time.  The Worker
#      forwards it to IrisConversationDO via X-Iris-Build-Id; the DO uses it
#      to detect stale instances after a deploy and evict them (1012 close).
#   4. Runs the post-deploy check: connects to /api/voice-v2 as the E2E test
#      account, waits for server_connected, asserts server_version matches the
#      BUILD_ID just deployed.
#
# Prerequisites:
#   - CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set.
#     (Stored at agent/secrets/cloudflare.api_key and cloudflare.account_id.)
#   - E2E test account session cookie from tests/e2e/voice-helpers.ts
#     (default baked in; override with IRIS_SESSION_COOKIE env var).
#   - node >= 18 (native WebSocket via ws package).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${REPO_DIR}"

# 1. Derive BUILD_ID.
BUILD_ID="$(git rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%dT%H%M%SZ)"
echo "[deploy] BUILD_ID=${BUILD_ID}"

# 2. Client SPA build.
echo "[deploy] building client..."
npm run build

# 3. Deploy Worker with BUILD_ID injected.
echo "[deploy] deploying worker (IRIS_BUILD_ID=${BUILD_ID})..."
CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-}" \
CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}" \
npx wrangler deploy --define "IRIS_BUILD_ID:\"${BUILD_ID}\""
echo "[deploy] wrangler deploy complete."

# 4. Post-deploy check.
echo "[deploy] running post-deploy check..."
# Give CF a few seconds to route traffic to the new version.
sleep 3
node "${SCRIPT_DIR}/check-deploy.mjs" "${BUILD_ID}"

echo "[deploy] done. BUILD_ID=${BUILD_ID}"
