#!/bin/bash
# Pull the latest addressfix.tar.gz from GitHub and redeploy (keeps .env files).
#   sudo bash /opt/addressfix/deploy/update.sh
set -e
cd /tmp && rm -rf af-new && mkdir af-new && cd af-new
curl -fsSL https://github.com/qashdev/addressfix/raw/main/addressfix.tar.gz | tar -xz
cp /opt/addressfix/server/.env addressfix/server/.env
cp /opt/addressfix/web/.env.local addressfix/web/.env.local
rsync -a --delete --exclude node_modules --exclude .next --exclude .env --exclude .env.local addressfix/ /opt/addressfix/
cd /opt/addressfix/server && npm ci --omit=dev
cd /opt/addressfix/web && npm ci && npm run build
pm2 restart all
echo "Updated."
