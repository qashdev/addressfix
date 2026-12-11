#!/bin/bash
# Run after pasting MONGO_URI, STRIPE_SECRET_KEY, GOOGLE_API_KEY into /opt/addressfix/server/.env
#   sudo bash /opt/addressfix/deploy/finish.sh
set -e
cd /opt/addressfix/server
grep -q '^MONGO_URI=mongodb' .env || { echo "MONGO_URI missing in .env"; exit 1; }
if grep -q '^STRIPE_SECRET_KEY=sk_test_' .env; then npm run setup:stripe; else echo "No Stripe test key -> running without Stripe"; fi
pm2 delete api 2>/dev/null || true
pm2 start src/index.js --name api --cwd /opt/addressfix/server
pm2 save
sleep 3
curl -s localhost:4000/health; echo
echo "Admin key for /admin: $(grep ^ADMIN_KEY= .env | cut -d= -f2)"
