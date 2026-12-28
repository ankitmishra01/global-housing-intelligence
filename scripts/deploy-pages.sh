#!/usr/bin/env bash
# Publishes ./out (from scripts/build-pages.sh) to the gh-pages branch as a single fresh commit.
# GitHub Pages serves that branch at https://ankitmishra01.github.io/global-housing-intelligence/
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f out/index.html ] || { echo "Run scripts/build-pages.sh first" >&2; exit 1; }
# Publish only a build that passed every site check (scripts/verify-pages.mjs writes out/verify.json).
node -e 'const v=require("./out/verify.json"),h=require("./out/health.json");if(!v.ok||v.run_id!==h.run_id){console.error("out/verify.json is not a pass for this build: run node scripts/verify-pages.mjs");process.exit(1)}' \
  || exit 1
REMOTE=${PAGES_REMOTE:-$(git remote get-url origin)}
SRC="$(git rev-parse --abbrev-ref HEAD)@$(git rev-parse --short HEAD)"
TMP=$(mktemp -d)
cp -R out/. "$TMP/"
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C "$OLDPWD" config user.name || echo pages)" -c user.email="$(git -C "$OLDPWD" config user.email || echo pages@localhost)" \
  commit -q -m "Static GitHub Pages build from $SRC"
git push -q -f "$REMOTE" gh-pages
cd - >/dev/null && rm -rf "$TMP"
echo "Pushed gh-pages (built from $SRC)"
