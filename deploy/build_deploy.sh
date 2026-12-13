#!/usr/bin/env bash
# Builds the OcuEd deploy bundles from supabase/migrations/, as listed in deploy/manifest.txt.
# Each bundle is ONE transaction: if any statement fails, nothing is applied. Each migration has
# exactly one top-level "begin;" and "commit;" line; those are removed and a single begin/commit
# wraps the bundle. Re-run after changing any migration or the manifest.
#
#   deploy/build_deploy.sh               build every generated file into deploy/
#   deploy/build_deploy.sh OUT           build ONLY the core bundle (001-004) into OUT (as before)
#   deploy/build_deploy.sh --out-dir D   build every generated file into directory D
#   deploy/build_deploy.sh --check       exit 1 if any generated file in deploy/ is out of date
#   deploy/build_deploy.sh --list        print the migration files in application order
#
# The core bundle (02_ocued_deploy.sql) is byte-for-byte what the original builder produced.
# Module bundles also get a generated rollback (deploy/templates/module_rollback.sql).
#
# Refuses (exit 1, nothing written) when: a migration is not in the manifest, or listed twice; a
# number is used twice or is only reserved; a file name is not YYYYMMDD_NNN_name.sql with a real
# date; a migration numbered 006 or later is dated after today (use the actual creation date); a
# module migration creates an object without the module's prefix; a bundle needs a bundle that
# comes later; a hand-written preflight or a module's .down.sql is missing.
# Test hooks: OCUED_ROOT (repository root), OCUED_TODAY (YYYYMMDD).
set -euo pipefail
ROOT="${OCUED_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
MIG="$ROOT/supabase/migrations"
MANIFEST="$ROOT/deploy/manifest.txt"
TEMPLATE="$ROOT/deploy/templates/module_rollback.sql"
TODAY="${OCUED_TODAY:-$(date -u +%Y%m%d)}"
DATED_FROM=6   # migrations numbered from here on must not be future-dated (001-005 predate the rule)

die() { echo "build_deploy: $*" >&2; exit 1; }
[ -f "$MANIFEST" ] || die "missing $MANIFEST"

# ---------- read the manifest ----------
B_NAME=(); B_PREFIX=(); B_OUT=(); B_PRE=(); B_RB=(); B_REQ=(); B_NUMS=()
declare -A RESERVED=() NUM_BUNDLE=() FILE_OF_NUM=() BUNDLE_IDX=()
lineno=0
while IFS= read -r line || [ -n "$line" ]; do
  lineno=$((lineno + 1))
  line="${line%%#*}"; read -r -a f <<< "$line" || true
  [ ${#f[@]} -eq 0 ] && continue
  case "${f[0]}" in
    bundle)
      [ ${#f[@]} -ge 8 ] || die "manifest line $lineno: bundle needs NAME PREFIX OUTPUT PREFLIGHT ROLLBACK REQUIRES NNN..."
      name="${f[1]}"
      [[ "$name" =~ ^[a-z][a-z0-9]{1,15}$ ]] || die "manifest line $lineno: bad bundle name '$name'"
      [ -z "${BUNDLE_IDX[$name]:-}" ] || die "manifest line $lineno: bundle '$name' listed twice"
      if [ ${#B_NAME[@]} -eq 0 ]; then
        [ "$name" = core ] || die "manifest line $lineno: the first bundle must be 'core'"
        [ "${f[2]}" = - ] || die "manifest line $lineno: core has no prefix"
      else
        [ "$name" != core ] || die "manifest line $lineno: 'core' must be the first bundle"
        [[ "${f[2]}" =~ ^[a-z][a-z0-9]{1,10}_$ ]] || die "manifest line $lineno: module prefix must look like 'name_'"
        for p in "${B_PREFIX[@]}"; do [ "$p" != "${f[2]}" ] || die "manifest line $lineno: prefix ${f[2]} already used"; done
      fi
      for i in 3 4 5; do [[ "${f[$i]}" =~ ^[0-9]{2}_[a-z0-9_]+\.sql$ ]] || die "manifest line $lineno: bad file name '${f[$i]}'"; done
      [ -f "$ROOT/deploy/${f[4]}" ] || die "manifest line $lineno: preflight deploy/${f[4]} does not exist"
      for r in ${f[6]//,/ }; do
        [ "$r" = - ] && continue
        [ -n "${BUNDLE_IDX[$r]:-}" ] || die "manifest line $lineno: '$name' requires '$r', which must be listed before it"
      done
      nums=("${f[@]:7}")
      for n in "${nums[@]}"; do
        [[ "$n" =~ ^[0-9]{3}$ ]] || die "manifest line $lineno: bad migration number '$n'"
        [ -z "${NUM_BUNDLE[$n]:-}" ] || die "manifest line $lineno: number $n is already in bundle ${NUM_BUNDLE[$n]}"
        NUM_BUNDLE[$n]="$name"
      done
      BUNDLE_IDX[$name]=${#B_NAME[@]}
      B_NAME+=("$name"); B_PREFIX+=("${f[2]}"); B_OUT+=("${f[3]}"); B_PRE+=("${f[4]}"); B_RB+=("${f[5]}")
      B_REQ+=("${f[6]}"); B_NUMS+=("${nums[*]}")
      ;;
    reserved)
      [ ${#f[@]} -ge 3 ] && [[ "${f[1]}" =~ ^[0-9]{3}$ ]] || die "manifest line $lineno: reserved needs NNN NAME"
      [ -z "${RESERVED[${f[1]}]:-}" ] || die "manifest line $lineno: number ${f[1]} reserved twice"
      RESERVED[${f[1]}]="${f[2]}"
      ;;
    *) die "manifest line $lineno: unknown entry '${f[0]}'" ;;
  esac
done < "$MANIFEST"
[ ${#B_NAME[@]} -ge 1 ] || die "manifest has no bundles"
for n in "${!RESERVED[@]}"; do
  [ -z "${NUM_BUNDLE[$n]:-}" ] || die "number $n is both reserved and in bundle ${NUM_BUNDLE[$n]}: remove the reserved line"
done
# Numbers must increase through the manifest (application order = number order).
prev=0
for nums in "${B_NUMS[@]}"; do for n in $nums; do
  [ $((10#$n)) -gt $prev ] || die "manifest: migration numbers must increase through the manifest ($n after $(printf %03d $prev))"
  prev=$((10#$n))
done; done

# ---------- check the migration files ----------
shopt -s nullglob
for path in "$MIG"/*; do
  base="$(basename "$path")"
  [[ "$base" =~ ^([0-9]{8})_([0-9]{3})_[a-z0-9_]+\.sql$ ]] || die "$base: name must be YYYYMMDD_NNN_name.sql"
  d="${BASH_REMATCH[1]}"; n="${BASH_REMATCH[2]}"
  [ "$(date -u -d "${d:0:4}-${d:4:2}-${d:6:2}" +%Y%m%d 2>/dev/null || true)" = "$d" ] || die "$base: $d is not a real date"
  if [ $((10#$n)) -ge $DATED_FROM ] && [ "$d" -gt "$TODAY" ]; then
    die "$base: dated $d, after today ($TODAY). Use the actual creation date."
  fi
  [ -z "${FILE_OF_NUM[$n]:-}" ] || die "number $n is used by both ${FILE_OF_NUM[$n]} and $base"
  FILE_OF_NUM[$n]="$base"
  if [ -z "${NUM_BUNDLE[$n]:-}" ]; then
    [ -n "${RESERVED[$n]:-}" ] && die "$base: number $n is only reserved (for ${RESERVED[$n]}); add its bundle line to deploy/manifest.txt"
    die "$base: not listed in deploy/manifest.txt"
  fi
  n_begin=$(grep -c '^begin;$' "$path" || true); n_commit=$(grep -c '^commit;$' "$path" || true)
  if [ "$n_begin" != 1 ] || [ "$n_commit" != 1 ]; then die "$path must have exactly one top-level begin;/commit;"; fi
done
for n in "${!NUM_BUNDLE[@]}"; do
  [ -n "${FILE_OF_NUM[$n]:-}" ] || die "manifest lists migration $n (bundle ${NUM_BUNDLE[$n]}) but supabase/migrations/ has no such file"
done

# Module migrations may only create objects named with the module prefix (ownership = prefix).
for i in "${!B_NAME[@]}"; do
  [ "$i" -eq 0 ] && continue
  for n in ${B_NUMS[$i]}; do
    bad=$(grep -oiE 'create +(or +replace +)?(table|view|materialized +view|function|procedure|sequence|type)( +if +not +exists)? +(public\.)?"?[a-z0-9_]+' \
            "$MIG/${FILE_OF_NUM[$n]}" | awk '{print tolower($NF)}' | sed 's/^public\.//; s/"//g' | grep -v "^${B_PREFIX[$i]}" || true)
    [ -z "$bad" ] || die "${FILE_OF_NUM[$n]}: objects without the '${B_PREFIX[$i]}' prefix of module ${B_NAME[$i]}: $(echo $bad)"
    badtrg=$(grep -oiE 'create +(or +replace +)?(constraint +)?trigger +"?[a-z0-9_]+' "$MIG/${FILE_OF_NUM[$n]}" | awk '{print tolower($NF)}' \
               | sed 's/"//g' | grep -v "^${B_PREFIX[$i]}" || true)
    [ -z "$badtrg" ] || die "${FILE_OF_NUM[$n]}: triggers without the '${B_PREFIX[$i]}' prefix of module ${B_NAME[$i]}: $(echo $badtrg)"
  done
  [ "${B_RB[$i]}" != - ] || die "module ${B_NAME[$i]} needs a rollback file"
  [ -f "$ROOT/deploy/modules/${B_NAME[$i]}.down.sql" ] || die "module ${B_NAME[$i]}: missing deploy/modules/${B_NAME[$i]}.down.sql"
  [ -f "$TEMPLATE" ] || die "missing $TEMPLATE"
done

# ---------- writers ----------
files_of() { local n; for n in $1; do printf '%s\n' "${FILE_OF_NUM[$n]}"; done; }

write_core() {   # byte-for-byte the original builder's output
  local nums="$1"
  echo "-- OcuEd deployment step 2: APPLY MIGRATIONS 001-004 (one transaction)"
  echo "-- GENERATED by deploy/build_deploy.sh from supabase/migrations/. Do not edit by hand."
  echo "-- Safe to re-run. Changes the schema and privileges; does not change or delete any existing row."
  echo "-- Run deploy/01_preflight_check.sql first and stop if it shows STOP."
  echo
  echo "begin;"
  local f
  for f in $(files_of "$nums"); do
    echo
    echo "-- ======================================================================"
    echo "-- $f"
    echo "-- ======================================================================"
    grep -v -e '^begin;$' -e '^commit;$' "$MIG/$f"
  done
  echo
  echo "commit;"
}

write_module() {
  local i="$1" f
  echo "-- OcuEd module '${B_NAME[$i]}': APPLY MIGRATION(S) ${B_NUMS[$i]} (one transaction)"
  echo "-- GENERATED by deploy/build_deploy.sh from supabase/migrations/ (deploy/manifest.txt). Do not edit by hand."
  echo "-- Needs the core deploy (02_ocued_deploy.sql)$( [ "${B_REQ[$i]}" = - ] || echo " and module(s) ${B_REQ[$i]}")."
  echo "-- Run deploy/${B_PRE[$i]} first and stop if it shows STOP. Undo with deploy/${B_RB[$i]}."
  echo
  echo "begin;"
  for f in $(files_of "${B_NUMS[$i]}"); do
    echo
    echo "-- ======================================================================"
    echo "-- $f"
    echo "-- ======================================================================"
    grep -v -e '^begin;$' -e '^commit;$' "$MIG/$f"
  done
  echo
  echo "commit;"
}

write_module_rollback() {
  local i="$1" down="$ROOT/deploy/modules/${B_NAME[$i]}.down.sql"
  local prefix_like="${B_PREFIX[$i]//_/\\_}%"   # LIKE pattern with escaped underscores: orie\_%
  local deps="" j r q="'"
  for j in "${!B_NAME[@]}"; do
    for r in ${B_REQ[$j]//,/ }; do if [ "$r" = "${B_NAME[$i]}" ]; then deps="${deps:+$deps,}${B_PREFIX[$j]}"; fi; done
  done
  while IFS= read -r l || [ -n "$l" ]; do
    if [ "$l" = "-- @MODULE_DOWN@" ]; then
      echo "  -- ---- module-specific steps: deploy/modules/${B_NAME[$i]}.down.sql ----"
      sed 's/^/  /; s/^  $//' "$down"
      echo "  -- ---- end of module-specific steps ----"
    else
      l="${l//@MODULE@/${B_NAME[$i]}}"; l="${l//@PREFIX@/${B_PREFIX[$i]}}"
      l="${l//@PREFIX_LIKE@/$prefix_like}"; l="${l//@ROLLBACK_FILE@/${B_RB[$i]}}"
      l="${l//@MIGRATIONS@/${B_NUMS[$i]}}"; l="${l//@DEPENDENT_PREFIXES@/$q\{$deps\}$q}"
      printf '%s\n' "$l"
    fi
  done < "$TEMPLATE"
}

build_all() {   # $1 = output directory
  local out="$1" i
  write_core "${B_NUMS[0]}" > "$out/${B_OUT[0]}"
  for i in "${!B_NAME[@]}"; do
    [ "$i" -eq 0 ] && continue
    write_module "$i" > "$out/${B_OUT[$i]}"
    write_module_rollback "$i" > "$out/${B_RB[$i]}"
  done
}
generated_files() { local i; echo "${B_OUT[0]}"; for i in "${!B_NAME[@]}"; do [ "$i" -eq 0 ] || echo "${B_OUT[$i]} ${B_RB[$i]}"; done; }

case "${1:-}" in
  --list)
    for nums in "${B_NUMS[@]}"; do files_of "$nums"; done ;;
  --check)
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    build_all "$tmp"; stale=0
    for f in $(generated_files); do
      cmp -s "$tmp/$f" "$ROOT/deploy/$f" || { echo "deploy/$f is out of date: run deploy/build_deploy.sh"; stale=1; }
    done
    exit $stale ;;
  --out-dir)
    [ -n "${2:-}" ] && [ -d "$2" ] || die "--out-dir needs an existing directory"
    build_all "$2"; echo "wrote $(generated_files | tr '\n' ' ')to $2" ;;
  "")
    build_all "$ROOT/deploy"; for f in $(generated_files); do echo "wrote $ROOT/deploy/$f"; done ;;
  -*) die "unknown option $1" ;;
  *)
    write_core "${B_NUMS[0]}" > "$1"; echo "wrote $1" ;;
esac
