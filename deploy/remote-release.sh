#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

mode="${1:-}"
release_id="${2:-}"
if [[ "$mode" != preflight && "$mode" != activate ]] ||
   [[ ! "$release_id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]+(-worktree)?$ ]]; then
  printf 'Invalid release mode or identifier\n' >&2
  exit 2
fi

release_root="${MANHWA_RELEASE_ROOT:-/var/www/manhwa-releases}"
shared="${MANHWA_SHARED_DIR:-/var/www/manhwa-shared}"
components=(api frontend presence)
declare -A current=(
  [api]="${MANHWA_CURRENT_API:-/var/www/manhwa-api}"
  [frontend]="${MANHWA_CURRENT_FRONTEND:-/var/www/manhwa-nextjs}"
  [presence]="${MANHWA_CURRENT_PRESENCE:-/var/www/manhwa-presence}"
)
declare -A services=( [api]=manhwa-api [frontend]=manhwa-nextjs [presence]=manhwa-presence )
declare -A old
service_user="${MANHWA_SERVICE_USER:-www-data}"
archive_dir="${MANHWA_ARCHIVE_DIR:-/tmp}"

for tool in tar npm node python3 pg_dump pg_restore curl systemctl runuser; do
  command -v "$tool" >/dev/null || { printf 'Missing remote command: %s\n' "$tool" >&2; exit 1; }
done
for component in "${components[@]}"; do
  [[ -L "${current[$component]}" ]] || { printf '%s must be a release symlink; see deploy/README.md\n' "${current[$component]}" >&2; exit 1; }
  old[$component]="$(readlink -f "${current[$component]}")"
  [[ -d "${old[$component]}" ]] || { printf 'Broken release symlink: %s\n' "${current[$component]}" >&2; exit 1; }
  [[ -f "$shared/$component.env" ]] || { printf 'Missing shared environment: %s.env\n' "$component" >&2; exit 1; }
  runuser -u "$service_user" -- test -r "$shared/$component.env" || { printf 'Service cannot read %s.env\n' "$component" >&2; exit 1; }
  systemctl is-active --quiet "${services[$component]}" || { printf 'Service inactive: %s\n' "${services[$component]}" >&2; exit 1; }
done
for dir in "$shared/uploads" "$shared/data" "$shared/logs" "$shared/backups"; do
  [[ -d "$dir" ]] || { printf 'Missing persistent directory: %s\n' "$dir" >&2; exit 1; }
done
if [[ "$mode" == preflight ]]; then
  printf 'Remote release layout passed preflight\n'
  exit 0
fi

for component in "${components[@]}"; do
  archive="$archive_dir/manhwa-$release_id-$component.tar.gz"
  [[ -f "$archive" ]] || { printf 'Missing release archive: %s\n' "$component" >&2; exit 1; }
  tar -tzf "$archive" >/dev/null
done

activated=0
rollback() {
  code="$?"
  if (( activated )); then
    printf 'Release failed; restoring previous code symlinks. Database is NOT restored.\n' >&2
    for component in "${components[@]}"; do
      ln -s "${old[$component]}" "${current[$component]}.rollback-$release_id"
      mv -Tf "${current[$component]}.rollback-$release_id" "${current[$component]}"
    done
    for component in "${components[@]}"; do systemctl restart "${services[$component]}" || true; done
  fi
  exit "$code"
}
trap rollback ERR

for component in "${components[@]}"; do
  new="$release_root/$component/releases/$release_id"
  [[ ! -e "$new" ]] || { printf 'Release already exists: %s\n' "$component" >&2; exit 1; }
  mkdir -p "$new"
  tar -xzf "$archive_dir/manhwa-$release_id-$component.tar.gz" -C "$new" \
    $([[ "$component" == frontend ]] || printf '%s' '--strip-components=1')
  ln -s "$shared/$component.env" "$new/.env"
  if [[ "$component" == api ]]; then
    for name in uploads data logs; do ln -s "$shared/$name" "$new/$name"; done
    (cd "$new" && npm ci --omit=dev)
    (cd "$new" && node -e "require('./src/config/validateRuntime').validateRuntime(require('dotenv').config().parsed)")
  elif [[ "$component" == presence ]]; then
    (cd "$new" && npm ci --omit=dev)
  fi
  chown -R "$service_user:$service_user" "$new"
done

(
  cd "$release_root/api/releases/$release_id"
  node - "$shared/api.env" "$shared/frontend.env" "$shared/presence.env" <<'NODE'
const fs = require('node:fs');
const dotenv = require('dotenv');
const api = dotenv.parse(fs.readFileSync(process.argv[2]));
const frontend = dotenv.parse(fs.readFileSync(process.argv[3]));
if (!api.INTERNAL_API_KEY || api.INTERNAL_API_KEY.length < 32 ||
    api.INTERNAL_API_KEY !== frontend.INTERNAL_API_KEY ||
    frontend.NEXT_PUBLIC_INTERNAL_API_KEY) {
  console.error('Internal API key is missing, mismatched, too short, or public');
  process.exit(1);
}
const push = ['NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'PUSH_SEND_SECRET'];
if (push.some((name) => frontend[name]) && push.some((name) => !frontend[name])) {
  console.error('Push configuration is incomplete');
  process.exit(1);
}
const presence = dotenv.parse(fs.readFileSync(process.argv[4]));
if (!presence.PRESENCE_SECRET || presence.PRESENCE_SECRET.length < 32 || frontend.PRESENCE_SECRET !== presence.PRESENCE_SECRET) {
  console.error('Presence secrets do not match');
  process.exit(1);
}
NODE
)

# Snapshot and verify before migration. A code rollback cannot undo schema changes.
backup="$shared/backups/$release_id.dump"
(cd "$release_root/api/releases/$release_id" && runuser -u "$service_user" -- node scripts/backup-db.js "$backup")
(cd "$release_root/api/releases/$release_id" && runuser -u "$service_user" -- npm run migrate:all)

for component in "${components[@]}"; do
  ln -s "$release_root/$component/releases/$release_id" "${current[$component]}.next-$release_id"
  mv -Tf "${current[$component]}.next-$release_id" "${current[$component]}"
  activated=1
done
for component in "${components[@]}"; do systemctl restart "${services[$component]}"; done

for attempt in {1..12}; do
  if curl --silent --fail --max-time 3 -H 'Origin: https://manhwaimperial.site' http://127.0.0.1:3000/api/health >/dev/null &&
     curl --silent --fail --max-time 3 -H 'Host: manhwaimperial.site' http://127.0.0.1:3001/ >/dev/null &&
     [[ "$(curl --silent --max-time 3 -o /dev/null -w '%{http_code}' \
       -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
       -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
       http://127.0.0.1:4001/)" == 101 ]]; then
    printf 'Release %s passed health checks; previous releases retained\n' "$release_id"
    trap - ERR
    # Keep the active release, recent rollback candidates, and the initial release.
    # Old unpacked releases and uploaded archives otherwise fill the same disk as PostgreSQL.
    python3 - "$release_root" "${current[api]}" "${current[frontend]}" "${current[presence]}" <<'PY' || printf 'Warning: old release cleanup failed\n' >&2
from pathlib import Path
import os
import shutil
import sys

root = Path(sys.argv[1])
links = dict(zip(('api', 'frontend', 'presence'), sys.argv[2:]))
for component, link in links.items():
    directory = root / component / 'releases'
    releases = sorted(
        (path for path in directory.iterdir() if path.is_dir() and not path.is_symlink()),
        key=lambda path: path.name,
        reverse=True,
    )
    active = Path(os.path.realpath(link))
    keep = set(path for path in releases if not path.name.startswith('initial-'))
    keep = set(sorted(keep, key=lambda path: path.name, reverse=True)[:4]) | {active} | {
        path for path in releases if path.name.startswith('initial-')
    }
    for path in releases:
        if path not in keep:
            shutil.rmtree(path)
PY
    for component in "${components[@]}"; do
      rm -f -- "$archive_dir/manhwa-$release_id-$component.tar.gz"
    done
    exit 0
  fi
  sleep 2
done
false
