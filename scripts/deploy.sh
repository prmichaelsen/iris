#!/usr/bin/env bash
# deploy.sh — build, deploy, and verify iris.
#
# Usage:
#   bash scripts/deploy.sh
#
# What it does:
#   1. Derives BUILD_ID from the current git commit short-hash.
#   2. Runs `vite build` (client SPA into dist/).
#   2.5 Bundle guard: dry-run wrangler to produce the Worker bundle;
#      fails if IRIS_BUILD_ID still appears as an identifier (unquoted
#      --define would leave the bare hash as a JS identifier, causing
#      ReferenceError on every request).
#   3. Runs `wrangler deploy` with --define IRIS_BUILD_ID injected so
#      every Worker bundle carries the build ID at compile time.  The Worker
#      forwards it to IrisConversationDO via X-Iris-Build-Id; the DO uses it
#      to detect stale instances after a deploy and evict them (1012 close).
#   4. Runs the post-deploy smoke check: connects to /api/voice-v2 as the E2E
#      test account, waits for server_connected, asserts server_version matches
#      the BUILD_ID just deployed.  On failure, automatically rolls back to the
#      previous Cloudflare Worker deployment.
#
# Prerequisites:
#   - CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set.
#     (Stored at agent/secrets/cloudflare.api_key and cloudflare.account_id.)
#   - The smoke check signs in as the E2E test account. Set
#     IRIS_SESSION_COOKIE, or IRIS_E2E_EMAIL and IRIS_E2E_PASSWORD; with
#     neither, they are read from the reflect secrets iris.e2e_email and
#     iris.e2e_password through `reflect secret exec`.
#   - node >= 18 (native WebSocket via ws package).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${REPO_DIR}"

# Resolve the smoke-check credentials before building, so a missing secret
# stops the deploy instead of rolling back a good one afterwards.
SMOKE=(node "${SCRIPT_DIR}/check-deploy.mjs")
if [[ -z "${IRIS_SESSION_COOKIE:-}" && ( -z "${IRIS_E2E_EMAIL:-}" || -z "${IRIS_E2E_PASSWORD:-}" ) ]]; then
  if ! reflect secret check iris.e2e_email >/dev/null 2>&1 || ! reflect secret check iris.e2e_password >/dev/null 2>&1 || ! reflect secret check iris.automation_secret >/dev/null 2>&1; then
    echo "[deploy] ERROR: no smoke-check credentials (see the header of this script)." >&2
    exit 1
  fi
  SMOKE=(reflect secret exec IRIS_E2E_EMAIL=iris.e2e_email IRIS_E2E_PASSWORD=iris.e2e_password IRIS_AUTOMATION_SECRET=iris.automation_secret -- "${SMOKE[@]}")
fi

# 1. Derive BUILD_ID.
BUILD_ID="$(git rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%dT%H%M%SZ)"
echo "[deploy] BUILD_ID=${BUILD_ID}"

# Sanity-check BUILD_ID: must be a hex string (git short hash) or a date
# string — never empty, never a path, never a shell-unsafe value.
if ! [[ "${BUILD_ID}" =~ ^[0-9a-fA-F]{7,40}$ ]] && \
   ! [[ "${BUILD_ID}" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
  echo "[deploy] ERROR: BUILD_ID='${BUILD_ID}' is not a valid git hash or date string." >&2
  echo "[deploy] Refusing to deploy — something is wrong with git rev-parse." >&2
  exit 1
fi

# 2. Client SPA build.
echo "[deploy] building client..."
npm run build

# 2.5. Bundle guard: dry-run to produce the Worker bundle and confirm that
# IRIS_BUILD_ID was replaced by a quoted string literal, not left as a bare
# identifier.  A missing or unquoted --define leaves the identifier in the
# bundle, which causes "ReferenceError: <hash> is not defined" on every
# request (this happened on 2026-12-11T21:29Z, commit be27b54).
echo "[deploy] running bundle guard (IRIS_BUILD_ID substitution check)..."
GUARD_DIR="$(mktemp -d)"
CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-}" \
CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}" \
npx wrangler deploy --dry-run --outdir "${GUARD_DIR}" \
  --define "IRIS_BUILD_ID:\"${BUILD_ID}\"" > /dev/null 2>&1 || {
  echo "[deploy] GUARD FAIL: wrangler dry-run failed — cannot verify bundle." >&2
  rm -rf "${GUARD_DIR}"
  exit 1
}
# If IRIS_BUILD_ID still appears as a word boundary in the bundle JS (not
# .map files, which embed raw sourcesContent and always mention the name),
# the substitution did not happen.
if grep -rqE '\bIRIS_BUILD_ID\b' --include="*.js" --exclude="*.map" "${GUARD_DIR}" 2>/dev/null; then
  echo "[deploy] GUARD FAIL: IRIS_BUILD_ID present as identifier in Worker bundle." >&2
  echo "[deploy] The --define substitution did not apply. Aborting deploy." >&2
  rm -rf "${GUARD_DIR}"
  exit 1
fi
rm -rf "${GUARD_DIR}"
echo "[deploy] bundle guard passed — IRIS_BUILD_ID resolved to \"${BUILD_ID}\"."

# 3. Deploy Worker with BUILD_ID injected.
echo "[deploy] deploying worker (IRIS_BUILD_ID=${BUILD_ID})..."
CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-}" \
CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}" \
npx wrangler deploy --define "IRIS_BUILD_ID:\"${BUILD_ID}\""
echo "[deploy] wrangler deploy complete."

# 4. Post-deploy smoke check with auto-rollback.
echo "[deploy] running post-deploy check..."
# Give CF a few seconds to route traffic to the new version.
sleep 3
if ! "${SMOKE[@]}" "${BUILD_ID}"; then
  echo "[deploy] SMOKE CHECK FAILED — rolling back to previous deployment..." >&2
  CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-}" \
  CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}" \
  npx wrangler rollback --message "auto-rollback: smoke check failed for ${BUILD_ID}" || \
    echo "[deploy] WARNING: wrangler rollback also failed — manual intervention needed." >&2
  echo "[deploy] Rollback attempted. Check askiris.chat manually." >&2
  exit 1
fi

echo "[deploy] done. BUILD_ID=${BUILD_ID}"
