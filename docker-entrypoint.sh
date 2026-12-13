#!/bin/sh
# Orquesta OSS container entrypoint.
set -e

DATA_DIR="${ORQUESTA_DATA_DIR:-/app/data}"
mkdir -p "$DATA_DIR"

# Sessions must be signed with a secret unique to this install. If none was
# given, generate one on first boot and keep it in the data volume, so it
# survives restarts and upgrades. It is never baked into the image or the repo.
if [ -z "$BETTER_AUTH_SECRET" ]; then
  SECRET_FILE="$DATA_DIR/.auth-secret"
  if [ ! -s "$SECRET_FILE" ]; then
    umask 077
    node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" > "$SECRET_FILE"
    echo "[orquesta] Generated a session secret in $SECRET_FILE (keep the volume to keep sessions valid)"
  fi
  BETTER_AUTH_SECRET="$(cat "$SECRET_FILE")"
  export BETTER_AUTH_SECRET
fi

npx prisma db push --skip-generate
exec node -r tsx/cjs server.ts
