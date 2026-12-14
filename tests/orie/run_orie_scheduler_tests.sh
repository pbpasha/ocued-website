#!/usr/bin/env bash
# Isolated unit tests for the ORIE scheduled scanner's secret gate and RPC orchestration.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v deno >/dev/null 2>&1 || { echo "Deno is required to run ORIE scheduler handler tests"; exit 2; }
cd "$ROOT"
deno test tests/orie/orie_scheduler_handler.test.ts
