#!/usr/bin/env bash
set -Eeuo pipefail

# Run only after the one-time release layout in deploy/README.md is prepared.
# --preflight builds and packages locally; it never opens an SSH connection.
mode="${1:-}"
if [[ -n "$mode" && "$mode" != '--preflight' ]]; then
  printf 'Usage: bash deploy.sh [--preflight]\n' >&2
  exit 2
fi

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
for tool in npm rsync tar find rg git; do
  command -v "$tool" >/dev/null || { printf 'Missing command: %s\n' "$tool" >&2; exit 1; }
done

if [[ -n "${NEXT_PUBLIC_INTERNAL_API_KEY:-}" ]]; then
  printf 'NEXT_PUBLIC_INTERNAL_API_KEY must not be present during build\n' >&2
  exit 1
fi
for env_file in .env .env.local .env.production .env.production.local; do
  if [[ -f "$root_dir/manhwa-nextjs/$env_file" ]] &&
     rg -q '^[[:space:]]*NEXT_PUBLIC_INTERNAL_API_KEY[[:space:]]*=' "$root_dir/manhwa-nextjs/$env_file"; then
    printf 'NEXT_PUBLIC_INTERNAL_API_KEY must not be present in frontend env files\n' >&2
    exit 1
  fi
done
if [[ "$mode" != '--preflight' && -n "$(git -C "$root_dir" status --porcelain)" ]]; then
  printf 'Production release requires a clean, reviewed Git worktree\n' >&2
  exit 1
fi

umask 077
stage_dir="$(mktemp -d /tmp/manhwa-release-build.XXXXXX)"
trap 'rm -rf -- "$stage_dir"' EXIT
if [[ "$mode" == '--preflight' ]]; then
  release_id="preflight-$(date -u +%Y%m%dT%H%M%SZ)"
else
  release_id="$(date -u +%Y%m%dT%H%M%SZ)-$(git -C "$root_dir" rev-parse --short HEAD)"
fi

printf 'Preparing frontend in %s\n' "$stage_dir"
mkdir -p "$stage_dir/frontend"
rsync -a --exclude node_modules --exclude .next --exclude .next-cover-review \
  "$root_dir/manhwa-nextjs/" "$stage_dir/frontend/"
(
  cd "$stage_dir/frontend"
  npm ci
  NEXT_PUBLIC_SITE_URL=https://manhwaimperial.site \
  NEXT_PUBLIC_PRESENCE_URL=wss://manhwaimperial.site/presence npm run build
  test -d .next/standalone
  if find public .next/static -type f -name '*.map' -print -quit | rg -q .; then
    printf 'Public source map found in frontend artifact\n' >&2
    exit 1
  fi
  if rg -q 'NEXT_PUBLIC_INTERNAL_API_KEY' .next/static; then
    printf 'Internal API key reference found in browser bundle\n' >&2
    exit 1
  fi
  find .next/standalone -type f \( -name '.env' -o -name '.env.*' \) -delete
  find .next/standalone -type f -name '*.map' -delete
  mkdir -p .next/standalone/.next
  cp -a .next/static .next/standalone/.next/static
  cp -a public .next/standalone/public
  tar -C .next/standalone -czf "$stage_dir/frontend.tar.gz" .
)

tar -C "$root_dir" \
  --exclude='manhwa-api/node_modules' --exclude='manhwa-api/.env' --exclude='manhwa-api/.env.*' \
  --exclude='manhwa-api/uploads' --exclude='manhwa-api/data' --exclude='manhwa-api/logs' \
  --exclude='manhwa-api/tmp' --exclude='manhwa-api/temp' \
  --exclude='manhwa-api/src/config/google-indexing-credentials.json' \
  --exclude='*.test.*' --exclude='*.spec.*' \
  -czf "$stage_dir/api.tar.gz" manhwa-api
tar -C "$root_dir" \
  --exclude='presence-server/node_modules' --exclude='presence-server/.env' --exclude='presence-server/.env.*' \
  --exclude='presence-server/test' \
  -czf "$stage_dir/presence.tar.gz" presence-server

if tar -tzf "$stage_dir/frontend.tar.gz" | rg -q '(^|/)(\.env(\.|$)|[^/]+\.map$)' ||
   tar -tzf "$stage_dir/api.tar.gz" | rg -q '(^|/)(\.env(\.|$)|google-indexing-credentials\.json$|uploads/|data/|logs/)' ||
   tar -tzf "$stage_dir/presence.tar.gz" | rg -q '(^|/)\.env(\.|$)'; then
  printf 'Release archive contains a secret, persistent directory, or source map\n' >&2
  exit 1
fi

printf 'Local release build and archive checks passed: %s\n' "$release_id"
if [[ "$mode" == '--preflight' ]]; then exit 0; fi

command -v ssh >/dev/null
remote="${DEPLOY_USER:-root}@${PRODUCTION_DEPLOY_HOST:?Set PRODUCTION_DEPLOY_HOST}"
ssh -o BatchMode=yes "$remote" bash -s -- preflight "$release_id" < "$root_dir/deploy/remote-release.sh"
for component in frontend api presence; do
  rsync --archive "$stage_dir/$component.tar.gz" "$remote:/tmp/manhwa-$release_id-$component.tar.gz"
done
ssh -o BatchMode=yes "$remote" bash -s -- activate "$release_id" < "$root_dir/deploy/remote-release.sh"
