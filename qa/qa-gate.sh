#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

DEV_TOOLS="/data/OpenBot/Agents/agent-98bae1e7-62f3-406e-bd88-6010f83ae99d/.local-dev-tools"
if [[ -d "${DEV_TOOLS}/node/bin" ]]; then
  export PATH="${DEV_TOOLS}/node/bin:${DEV_TOOLS}/npm/bin:${DEV_TOOLS}/sqlite/usr/bin:${PATH}"
fi

RUN_FULL=0
RUN_PIVOT_ACCEPTANCE=0
for arg in "$@"; do
  case "${arg}" in
    --full) RUN_FULL=1 ;;
    --with-pivot-acceptance) RUN_PIVOT_ACCEPTANCE=1 ;;
    *)
      echo "Unknown option: ${arg}" >&2
      echo "Usage: bash qa/qa-gate.sh [--full] [--with-pivot-acceptance]" >&2
      exit 2
      ;;
  esac
done

echo "=== OutboundOS Independent QA Gate ==="
echo "Revision: $(git rev-parse HEAD)"
echo "Node:     $(node -v)"
echo "npm:      $(npm -v)"
echo "sqlite3:  $(sqlite3 --version | awk '{print $1}')"

echo ""
echo "[1/4] Repository hygiene check"
npm run check:hygiene

echo ""
echo "[2/4] Baseline workspace, Clerk role, and mobile unit suites"
node --test \
  test/workspaces.test.js \
  test/workspaceMembers.test.js \
  test/workspaceMemberRoutes.test.js \
  test/clerkRoles.test.js \
  test/clerkTeam.test.js \
  test/mobileSales.test.js \
  test/passkeyCapability.test.js

echo ""
echo "[3/4] Synthetic workspace & role isolation harness (disposable migrated SQLite DBs)"
node --test qa/workspace-role-isolation.test.js

if [[ "${RUN_FULL}" -eq 1 ]]; then
  echo ""
  echo "[4/4] Full baseline unit and integration suites (disposable SQLite DB)"
  npm test
  npm run test:integration
else
  echo ""
  echo "[4/4] Full baseline suites skipped (pass --full to include npm test and npm run test:integration)"
fi

if [[ "${RUN_PIVOT_ACCEPTANCE}" -eq 1 ]]; then
  echo ""
  echo "[+] Post-patch pivot acceptance suite (Mobile Orders + Capability patch)"
  node --test qa/pivot-acceptance.test.js
fi

echo ""
echo "QA Gate completed successfully."
