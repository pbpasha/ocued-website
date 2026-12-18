#!/usr/bin/env bash
# Builds deploy/orie/edge-functions/<name>/index.ts: each ORIE Edge Function (index.ts + handler.ts +
# _shared/orie/*) in ONE file, for pasting into the Supabase dashboard's function editor (same method as
# deploy/build_edge_function.sh). supabase-js stays a pinned npm: import. Contains no keys or secrets.
# Needs Node and network access to npm (esbuild 0.25.12 via npx).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUTDIR="${1:-$ROOT/deploy/orie/edge-functions}"
ESBUILD="${ESBUILD:-npx --yes esbuild@0.25.12}"
for fn in ${ORIE_FUNCTIONS:-orie-literature orie-conference-scan orie-conference-scheduler orie-ai}; do
  mkdir -p "$OUTDIR/$fn"
  $ESBUILD "$ROOT/supabase/functions/$fn/index.ts" --bundle --format=esm --platform=neutral --target=es2022 \
    --alias:@supabase/supabase-js=npm:@supabase/supabase-js@2.120.0 \
    --external:npm:* --legal-comments=none --log-level=warning \
    --banner:js="// @ts-nocheck
// OcuEd $fn Edge Function: GENERATED single-file build of supabase/functions/$fn
// by deploy/orie/build_orie_edge_functions.sh. Do not edit by hand. Contains no keys or secrets." \
    --outfile="$OUTDIR/$fn/index.ts"
  echo "wrote $OUTDIR/$fn/index.ts"
done
