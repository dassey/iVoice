#!/usr/bin/env bash
# Sync this repo's git-ignored files with its private vault folder.
# Usage: ./vault.sh push | pull [-f]
set -euo pipefail
VAULT_REPO="${VAULT_REPO:-https://github.com/dassey/private}"
ROOT="$(git rev-parse --show-toplevel)"
PROJECT="${VAULT_PROJECT:-$(basename "$ROOT")}"
KEY="${VAULT_AGE_KEY:-$HOME/.config/age/vault.txt}"
SKIP='(^|/)(node_modules|dist|build|out|target|\.venv|venv|__pycache__|\.cache|\.next|coverage)(/|$)'
SECRET='^(\.env(\..*)?|.*\.(pem|key|p12|pfx|keystore|jks|age)|id_(rsa|ed25519|ecdsa)(\.pub)?|.*(secret|credential|token|passw).*)$'
MAX=$((50 * 1024 * 1024))

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
git clone -q --depth 1 --filter=blob:none --sparse "$VAULT_REPO" "$tmp/v"
git -C "$tmp/v" sparse-checkout set "projects/$PROJECT"
dir="$tmp/v/projects/$PROJECT/ignored"

case "${1:-}" in
push)
  rm -rf "$dir"; mkdir -p "$dir"
  git -C "$ROOT" ls-files -z --others --ignored --exclude-standard |
  while IFS= read -r -d '' f; do
    [[ "$f" =~ $SKIP ]] && continue
    [ -f "$ROOT/$f" ] || continue
    if [ "$(wc -c < "$ROOT/$f")" -gt "$MAX" ]; then echo "skipped (over 50 MB): $f"; continue; fi
    mkdir -p "$dir/$(dirname "$f")"
    if [[ "$(basename "$f")" =~ $SECRET ]]; then
      age -R "$tmp/v/.age-recipients" -o "$dir/$f.age" "$ROOT/$f"
    else
      cp -p "$ROOT/$f" "$dir/$f"
    fi
  done
  git -C "$tmp/v" add -A "projects/$PROJECT"
  if git -C "$tmp/v" diff --cached --quiet; then echo "vault already up to date"; exit 0; fi
  git -C "$tmp/v" -c user.name=dassey \
    -c user.email=114710612+dassey@users.noreply.github.com \
    commit -qm "$PROJECT: update ignored files"
  git -C "$tmp/v" push -q
  echo "pushed to vault: projects/$PROJECT/ignored"
  ;;
pull)
  force="${2:-}"
  [ -d "$dir" ] || { echo "nothing stored for $PROJECT"; exit 0; }
  (cd "$dir" && find . -type f -print0) |
  while IFS= read -r -d '' f; do
    f="${f#./}"; out="$ROOT/${f%.age}"
    if [ -e "$out" ] && [ "$force" != "-f" ]; then echo "kept existing: ${f%.age}"; continue; fi
    mkdir -p "$(dirname "$out")"
    if [[ "$f" == *.age ]]; then
      if [ -f "$KEY" ]; then age -d -i "$KEY" -o "$out" "$dir/$f"
      else echo "skipped (no key at $KEY): ${f%.age}"; fi
    else
      cp -p "$dir/$f" "$out"
    fi
  done
  ;;
*) echo "usage: ./vault.sh push | pull [-f]"; exit 1 ;;
esac
