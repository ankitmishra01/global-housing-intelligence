#!/usr/bin/env bash
# Builds the static GitHub Pages copy into ./out, served at
#   https://ankitmishra01.github.io/global-housing-intelligence/
# Every page is rendered at build time, read-only, from one of two data sources (DATA_SOURCE):
#   database  the same TURSO_DATABASE_URL / TURSO_AUTH_TOKEN as the site (ENV_FILE=path/to/.env.local
#             loads them); every row read is recorded and packed into data/snapshot/db-rows.json.gz
#   snapshot  that stored file (lib/snapshot.js), when the database cannot be read
#   auto      (default) the database if it answers a read, else the snapshot
# Every page is labelled "Snapshot of <date>" with the date the rows were read.
# Request-time features (API routes, MCP, Ask AI, scenario builder, RSS, llms.txt, per-country
# share images) are set aside for this build and hidden in the UI. The Vercel build is unaffected.
# Deploy: scripts/build-pages.sh && scripts/deploy-pages.sh
set -euo pipefail
cd "$(dirname "$0")/.."

BASE=/global-housing-intelligence
SITE="https://ankitmishra01.github.io$BASE"
STASH=.pages-stash
# Server-only routes, as paths under src/app.
ASIDE=(api ask scenario api-docs feed.xml llms.txt "countries/[iso3]/feed.xml" "countries/[iso3]/opengraph-image.tsx")

restore() {
  for p in "${ASIDE[@]}"; do
    if [ -e "$STASH/$p" ]; then mkdir -p "$(dirname "src/app/$p")"; rm -rf "src/app/$p"; mv "$STASH/$p" "src/app/$p"; fi
  done
  rm -rf "$STASH"
}
trap restore EXIT

if [ -n "${ENV_FILE:-}" ]; then set -a; . "$ENV_FILE"; set +a; fi
SOURCE=${DATA_SOURCE:-auto}
[ "${DATA_SNAPSHOT_REPLAY:-}" = 1 ] && SOURCE=snapshot
if [ "$SOURCE" = auto ]; then
  if node scripts/data-source.mjs probe; then SOURCE=database; else SOURCE=snapshot; echo "Building from the stored data snapshot instead." >&2; fi
fi
RECORD=""
case "$SOURCE" in
  database)
    [ -n "${TURSO_DATABASE_URL:-}" ] || { echo "TURSO_DATABASE_URL is not set (use ENV_FILE=.env.local)" >&2; exit 1; }
    unset DATA_SNAPSHOT_REPLAY
    RECORD=$(mktemp -d); export DATA_SNAPSHOT_RECORD="$RECORD" ;;
  snapshot) export DATA_SNAPSHOT_REPLAY=1 ;;
  *) echo "DATA_SOURCE must be auto, database or snapshot" >&2; exit 1 ;;
esac
read -r READ_AT RUN_AT < <(node scripts/data-source.mjs dates)
echo "Data: $SOURCE, read $READ_AT, projection run $RUN_AT"

rm -rf out "$STASH"
# A stale data cache would bake old numbers into the pages (KEEP_DATA_CACHE=1 skips this for a quick rebuild).
[ -n "${KEEP_DATA_CACHE:-}" ] || rm -rf .next/cache/fetch-cache
# output: "export" cannot build request-time route handlers, so set them aside for this build.
for p in "${ASIDE[@]}"; do
  if [ -e "src/app/$p" ]; then mkdir -p "$(dirname "$STASH/$p")"; mv "src/app/$p" "$STASH/$p"; fi
done

STATIC_EXPORT=1 \
NEXT_PUBLIC_STATIC_EXPORT=1 \
NEXT_PUBLIC_BASE_PATH="$BASE" \
NEXT_PUBLIC_SITE_URL="$SITE" \
NEXT_PUBLIC_SNAPSHOT_DATE="$READ_AT" \
NEXT_PUBLIC_SNAPSHOT_RUN="$RUN_AT" \
  npx next build

touch out/.nojekyll   # GitHub Pages must serve the _next/ directory as-is.
node scripts/pages-health.mjs   # out/health.json, read by sync/probe.js and scripts/verify-pages.mjs

# A database build refreshes the stored snapshot, so the next build can fall back to these rows.
if [ -n "$RECORD" ]; then
  node scripts/snapshot-pack.mjs "$RECORD" --read-at "$READ_AT" --note "Rows the $READ_AT Pages build read from the database."
  rm -rf "$RECORD"
fi

# Country codes are upper case; send lower-case links (/countries/can/) to the built page.
perl -0pi -e 's#<head>#<head><script>(function(){var m=location.pathname.match(/^\\/global-housing-intelligence\\/countries\\/([a-z]{3})(\\/.*)?\$/);if(m)location.replace("/global-housing-intelligence/countries/"+m[1].toUpperCase()+(m[2]||"/"));})();</script>#' out/404.html

echo "Static site ready in ./out ($(find out -type f | wc -l | tr -d ' ') files, $(du -sh out | cut -f1))"
