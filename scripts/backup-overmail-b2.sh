#!/usr/bin/env bash
# =============================================================================
# Overmail Automated Off-Site Backup (Cloudflare D1 + R2 -> Backblaze B2)
# - Zero persistent disk usage on the VPS (D1 dump is temp-compressed & deleted;
#   R2 -> B2 streams directly via rclone with $0 R2 egress fees).
# - Keep secrets in /etc/overmail-backup.env with `chmod 600` (never commit!).
#
# Expected /etc/overmail-backup.env variables:
#   CLOUDFLARE_API_TOKEN="..."        # Scoped token: D1 Read + Account Read
#   CLOUDFLARE_ACCOUNT_ID="..."       # Cloudflare Account ID
#   OVERMAIL_D1_NAME="mailflare"      # D1 database name
#   OVERMAIL_R2_BUCKET="mailflare-raw"
#   OVERMAIL_B2_BUCKET="overmail-backups"
#   RCLONE_R2_REMOTE="cf-r2"          # rclone remote name for Cloudflare R2
#   RCLONE_B2_REMOTE="b2"             # rclone remote name for Backblaze B2
#   D1_RETENTION_DAYS="30"            # Days to retain D1 .sql.gz snapshots
# =============================================================================

set -euo pipefail

ENV_FILE="${OVERMAIL_BACKUP_ENV:-/etc/overmail-backup.env}"
LOG_PREFIX="[overmail-backup $(date -u '+%Y-%m-%dT%H:%M:%SZ')]"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "$LOG_PREFIX ERROR: Env file not found at $ENV_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID

D1_NAME="${OVERMAIL_D1_NAME:-mailflare}"
R2_BUCKET="${OVERMAIL_R2_BUCKET:-mailflare-raw}"
B2_BUCKET="${OVERMAIL_B2_BUCKET:-overmail-backups}"
R2_REMOTE="${RCLONE_R2_REMOTE:-cf-r2}"
B2_REMOTE="${RCLONE_B2_REMOTE:-b2}"
RETENTION_DAYS="${D1_RETENTION_DAYS:-30}"

STAMP="$(date -u '+%Y-%m-%d_%H%M')"
TMP_DIR="$(mktemp -d /tmp/overmail-d1-backup.XXXXXX)"
SQL_FILE="$TMP_DIR/${D1_NAME}-${STAMP}.sql"
GZ_FILE="${SQL_FILE}.gz"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "$LOG_PREFIX Starting backup (D1: $D1_NAME, R2: $R2_BUCKET -> B2: $B2_BUCKET)"

# 1. Export Cloudflare D1 -> gzip -> upload to Backblaze B2 -> delete temp file
echo "$LOG_PREFIX [1/3] Exporting D1 database..."
npx --yes wrangler d1 export "$D1_NAME" --remote --output "$SQL_FILE"
gzip -9 "$SQL_FILE"
GZ_SIZE="$(du -h "$GZ_FILE" | awk '{print $1}')"
echo "$LOG_PREFIX Uploading D1 snapshot ($GZ_SIZE) to ${B2_REMOTE}:${B2_BUCKET}/d1/..."
rclone copyto "$GZ_FILE" "${B2_REMOTE}:${B2_BUCKET}/d1/${D1_NAME}-${STAMP}.sql.gz" --retries 3

echo "$LOG_PREFIX Pruning D1 snapshots older than ${RETENTION_DAYS} days on B2..."
rclone delete "${B2_REMOTE}:${B2_BUCKET}/d1" --min-age "${RETENTION_DAYS}d"

# 2. Stream Cloudflare R2 -> Backblaze B2 directly (zero VPS disk usage, $0 R2 egress)
#    Backblaze B2 Lifecycle rule keeps hidden/deleted versions for 30 days automatically.
echo "$LOG_PREFIX [2/3] Syncing R2 (${R2_REMOTE}:${R2_BUCKET}) -> B2 (${B2_REMOTE}:${B2_BUCKET}/r2)..."
rclone sync "${R2_REMOTE}:${R2_BUCKET}" "${B2_REMOTE}:${B2_BUCKET}/r2" \
  --fast-list \
  --transfers 8 \
  --checkers 16 \
  --retries 3 \
  --stats-one-line \
  --stats 30s

# 3. Done
echo "$LOG_PREFIX [3/3] Backup completed successfully."
