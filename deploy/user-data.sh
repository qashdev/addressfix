#!/bin/bash
# EC2 user-data (Ubuntu 24.04). Installs Node, PM2, Nginx; downloads + builds AddressFix.
# Logs: /var/log/addressfix-setup.log
exec > /var/log/addressfix-setup.log 2>&1
set -eux

# 2 GB swap so `next build` fits on a 1 GB free-tier box
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs npm nginx curl
npm install -g pm2

TOKEN=$(curl -sX PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 300")
IP=$(curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4)

mkdir -p /opt && cd /opt
curl -fsSL https://github.com/qashdev/addressfix/raw/main/addressfix.tar.gz | tar -xz
cd /opt/addressfix

# ---- server .env (secrets left blank for the owner to paste) ----
cat > server/.env <<EOF
PORT=4000
MONGO_URI=
STRIPE_SECRET_KEY=
GOOGLE_API_KEY=
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_KEY=$(openssl rand -hex 12)
WEB_URL=http://$IP
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_ID=
STRIPE_METER_EVENT=address_validation
TRIAL_DAYS=30
EOF
chmod 600 server/.env

(cd server && npm ci --omit=dev)
(cd web && echo "NEXT_PUBLIC_API_URL=/api" > .env.local && npm ci && npm run build)

# ---- nginx: / -> Next (3000), /api -> Express (4000) ----
cat > /etc/nginx/sites-available/default <<'EOF'
server {
  listen 80 default_server;
  server_name _;
  client_max_body_size 1m;
  location /api/ {
    proxy_pass http://127.0.0.1:4000/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
  }
}
EOF
systemctl restart nginx

cd /opt/addressfix
pm2 start "npm start" --name web --cwd /opt/addressfix/web
pm2 save
env PATH=$PATH pm2 startup systemd -u root --hp /root
echo "SETUP DONE"
