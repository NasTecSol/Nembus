#!/usr/bin/env bash
# Nembus Ubuntu 24.04 EC2 Bootstrap Script
# Run as ubuntu (with sudo): chmod +x bootstrap-ec2.sh && sudo ./bootstrap-ec2.sh
set -euo pipefail

echo "==> 1. Updating system packages..."
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg lsb-release ufw fail2ban nginx certbot python3-certbot-nginx postgresql-client

echo "==> 2. Installing Docker Engine & Docker Compose plugin..."
install -m 0755 -d /etc/apt/keyrings
if [ ! -f /etc/apt/keyrings/docker.gpg ]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
fi
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

echo "==> 3. Creating dedicated non-root 'deploy' user for CI/CD..."
if ! id -u deploy >/dev/null 2>&1; then
  useradd -m -s /bin/bash deploy
fi
usermod -aG docker deploy
usermod -aG docker ubuntu || true

mkdir -p /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh

echo "==> 4. Preparing /opt/apps/nembus/{prod,dev} directories..."
mkdir -p /opt/apps/nembus/prod/images /opt/apps/nembus/prod/uploads
mkdir -p /opt/apps/nembus/dev/images /opt/apps/nembus/dev/uploads
chown -R deploy:deploy /opt/apps/nembus

echo "==> 5. Configuring UFW firewall (SSH 22, HTTP 80, HTTPS 443, POS gRPC 50051-50052)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 50051/tcp
ufw allow 50052/tcp
ufw --force enable

echo "==> 6. Enabling Fail2ban & Nginx..."
systemctl enable --now fail2ban
systemctl enable --now nginx

echo ""
echo "================================================================="
echo "EC2 Bootstrap Complete!"
echo "Next steps:"
echo "  1. Add your GitHub Actions deploy public key to /home/deploy/.ssh/authorized_keys"
echo "  2. Copy deploy/ec2/docker-compose.yml & .env into /opt/apps/nembus/prod and /opt/apps/nembus/dev"
echo "  3. Copy deploy/ec2/nginx/nasli8.conf to /etc/nginx/sites-available/nasli8.conf, symlink, and run certbot"
echo "================================================================="
