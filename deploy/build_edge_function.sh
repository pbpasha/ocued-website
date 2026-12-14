#!/usr/bin/env bash
# Builds deploy/edge-function/thesis-ai-draft/index.ts: the whole thesis-ai-draft function
# (index.ts + handler.ts + _shared/*) in ONE file, for pasting into the Supabase dashboard's
# function editor. The Supabase SDK stays a pinned npm: import (no AI SDK is included). Re-run after changing the function.
# Needs Node and network access to npm (uses esbuild 0.25.12 via npx).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/deploy/edge-function/thesis-ai-draft/index.ts}"
mkdir -p "$(dirname "$OUT")"
ESBUILD="${ESBUILD:-npx --yes esbuild@0.25.12}"
$ESBUILD "$ROOT/supabase/functions/thesis-ai-draft/index.ts" --bundle --format=esm --platform=neutral --target=es2022 \
  --alias:@supabase/supabase-js=npm:@supabase/supabase-js@2.120.0 \
  --external:npm:* --legal-comments=none --log-level=warning \
  --banner:js="// @ts-nocheck
// OcuEd thesis-ai-draft Edge Function: GENERATED single-file build of supabase/functions/thesis-ai-draft
// by deploy/build_edge_function.sh. Do not edit by hand. Contains no keys or secrets." \
  --outfile="$OUT"
echo "wrote $OUT"
