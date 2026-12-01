# Nembus AWS EC2 + Amazon RDS Production & Dev Setup Guide

This guide walks step-by-step through provisioning a new **AWS EC2** instance + **Amazon RDS PostgreSQL** database, hardening **SSH access**, configuring **HTTPS** for **`www.nasli8.com`** (Production) and **`dev.nasli8.com`** (Dev/QA), and connecting GitHub Actions CI/CD.

---

## 0. Branch & Deployment Strategy (2 BE + 2 FE + QA)

| Branch | Environment | Domain | Docker Image Tag | Trigger |
| :--- | :--- | :--- | :--- | :--- |
| `feature/*`, `fix/*` | PR Verification only | — | — | Pull Request → `development` (`ci-verify.yml` path-filtered) |
| `development` | **Dev / QA** | `https://dev.nasli8.com` | `:dev` / `:dev-<sha>` | Auto-deploy on merge (`deploy-pos-api.yml` / `deploy-pos-web.yml`) |
| `main` | **Production** | `https://www.nasli8.com` | `:prod` / `:prod-<sha>` | PR from `development` → `main` (with GitHub Environment approval gate) |
| `release-pos` / manual | **POS Desktop (`.exe`)** | Uploads to `CLOUD_URL` | `nembus-client.exe` | `release-pos-client.yml` (`channel: qa` → QA tests → `channel: stable`) |

**Recommended GitHub Branch Protection Rules:**
- Protect `development`: Require PR + `Monorepo CI Verification` passing.
- Protect `main`: Require PR from `development` + 1 reviewer approval + `Monorepo CI Verification` passing + **Required Reviewers** on GitHub Environment `production`.

---

## Step 1: Create AWS Security Groups (Networking First)

In the AWS Console → **EC2 → Security Groups** (same VPC for EC2 & RDS):

### 1A. EC2 Security Group (`nembus-ec2-sg`)
| Type | Protocol | Port | Source | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| SSH | TCP | `22` | Your Office/Admin IP + GitHub Actions (or temporary `0.0.0.0/0` during setup, hardened via key-only SSH + Fail2ban) | Admin & CI/CD SSH |
| HTTP | TCP | `80` | `0.0.0.0/0` | Redirect to HTTPS & Let's Encrypt ACME |
| HTTPS | TCP | `443` | `0.0.0.0/0` | `www.nasli8.com` & `dev.nasli8.com` |
| Custom TCP | TCP | `50051` | `0.0.0.0/0` (or store IPs) | Production POS gRPC Sync |
| Custom TCP | TCP | `50052` | Office/QA IP | Dev/QA POS gRPC Sync |

### 1B. RDS Security Group (`nembus-rds-sg`)
| Type | Protocol | Port | Source | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| PostgreSQL | TCP | `5432` | **`nembus-ec2-sg`** (Security Group ID!) | **Private access ONLY from EC2 — never `0.0.0.0/0`** |

---

## Step 2: Provision Amazon RDS PostgreSQL

In AWS Console → **RDS → Create database**:
1. **Creation method:** Standard create → **PostgreSQL** (version **16.x** or **17.x**).
2. **Templates:** Production (Multi-AZ optional for HA) or Dev/Test (single-AZ for cost optimization).
3. **DB instance identifier:** `nembus-db-prod` (you can host `nembus_master_prod` & `nembus_master_dev` on separate RDS instances for strict isolation, or start with two databases on one RDS instance and split later).
4. **Credentials:**
   - Master username: `nembus_admin`
   - Master password: Strong generated password (save in password manager).
5. **Instance configuration:** `db.t4g.medium` (Prod) or `db.t4g.micro`/`small` (starting out).
6. **Storage:** General Purpose SSD (`gp3`), 50 GB+, enable **Storage autoscaling** (max 200 GB).
7. **Connectivity:**
   - Same VPC as EC2
   - **Public access:** **No**
   - **VPC security group:** Choose existing → **`nembus-rds-sg`**
8. **Additional configuration:**
   - Initial database name: `nembus_master_prod`
   - Enable automated backups (7–14 days retention) & deletion protection for Prod.
9. Click **Create database** and copy the **Endpoint** (e.g. `nembus-db-prod.xxxx.me-south-1.rds.amazonaws.com`).

> **Note for Nembus Multi-Tenancy:** The RDS master user (`nembus_admin`) has `rds_superuser` + `CREATEDB`, allowing `apps/cloud-server` and `migrate-tenants` to create and migrate tenant databases automatically. Always include `?sslmode=require` in `MASTER_DB_URL`.

---

## Step 3: Launch the EC2 Instance & Elastic IP

In AWS Console → **EC2 → Launch instance**:
1. **Name:** `nembus-prod-ec2` (recommended: 1 EC2 for Prod and 1 smaller EC2 for Dev, or co-host both on one `t3.large` using ports `3000/8080` for Prod and `3001/8081` for Dev).
2. **AMI:** **Ubuntu Server 24.04 LTS (HVM), SSD Volume Type** (`x86_64` — required because Nembus's vendored FingerJet biometric `.so` libraries target `linux_amd64`).
3. **Instance type:** `t3.medium` (2 vCPU, 4 GB RAM) for single-env, or `t3.large` (2 vCPU, 8 GB RAM) if co-hosting Prod + Dev.
4. **Key pair (login):** Click **Create new key pair**:
   - Name: `nembus-ec2-admin`
   - Type: **ED25519**
   - Format: **`.pem`** (works on Windows OpenSSH, Mac, and Linux)
   - Download `nembus-ec2-admin.pem` immediately!
5. **Network settings:** Select existing security group → **`nembus-ec2-sg`**.
6. **Storage:** 50 GB `gp3` root volume.
7. **Elastic IP:** Go to **EC2 → Elastic IPs → Allocate Elastic IP → Associate** with `nembus-prod-ec2`. Record this static IP (e.g., `X.X.X.X`).

---

## Step 4: Set Up SSH Access & Bootstrap the Server

### 4A. Lock Down `.pem` Key Permissions Locally

**On Windows (PowerShell):**
```powershell
mkdir -Force $HOME\.ssh
Move-Item "$HOME\Downloads\nembus-ec2-admin.pem" "$HOME\.ssh\nembus-ec2-admin.pem"
icacls "$HOME\.ssh\nembus-ec2-admin.pem" /inheritance:r
icacls "$HOME\.ssh\nembus-ec2-admin.pem" /grant:r "$($env:USERNAME):(R)"
```

**On macOS / Linux:**
```bash
mkdir -p ~/.ssh
mv ~/Downloads/nembus-ec2-admin.pem ~/.ssh/nembus-ec2-admin.pem
chmod 400 ~/.ssh/nembus-ec2-admin.pem
```

### 4B. Add SSH Alias (`~/.ssh/config`)
Add this to `~/.ssh/config` (replace `<ELASTIC_IP>`):
```sshconfig
Host nembus-ec2
  HostName <ELASTIC_IP>
  User ubuntu
  IdentityFile ~/.ssh/nembus-ec2-admin.pem
  ServerAliveInterval 60
  ServerAliveCountMax 3
```
Test connecting:
```bash
ssh nembus-ec2
```

### 4C. Run the Bootstrap Script on EC2
From your local machine, upload `deploy/ec2/` to the server and run `bootstrap-ec2.sh`:
```bash
scp -r deploy/ec2 nembus-ec2:/tmp/nembus-ec2
ssh nembus-ec2 "chmod +x /tmp/nembus-ec2/bootstrap-ec2.sh && sudo /tmp/nembus-ec2/bootstrap-ec2.sh"
```
This installs Docker Engine, Docker Compose, Nginx, Certbot, UFW firewall, Fail2ban, creates the non-root `deploy` user, and prepares `/opt/apps/nembus/{prod,dev}`.

### 4D. Create a Dedicated SSH Key for GitHub Actions (`deploy` user)
**Never use your personal admin `.pem` in GitHub Actions.** Generate a dedicated key locally:
```bash
ssh-keygen -t ed25519 -C "github-actions-nembus-deploy" -f ~/.ssh/nembus_github_deploy -N ""
```
1. Copy the **public key** (`~/.ssh/nembus_github_deploy.pub`) onto EC2's `deploy` user:
   ```bash
   type ~/.ssh/nembus_github_deploy.pub | ssh nembus-ec2 "sudo tee -a /home/deploy/.ssh/authorized_keys >/dev/null"
   ```
   *(On macOS/Linux use `cat` instead of `type`.)*
2. Test connecting as `deploy`:
   ```bash
   ssh -i ~/.ssh/nembus_github_deploy deploy@<ELASTIC_IP> "docker --version && ls -la /opt/apps/nembus"
   ```
3. Save the **private key** (`~/.ssh/nembus_github_deploy`) — you will paste it into GitHub Secret `EC2_SSH_KEY` in Step 6.

### 4E. Harden SSH on EC2
On EC2 (`ssh nembus-ec2`), disable password auth and root login:
```bash
sudo tee /etc/ssh/sshd_config.d/99-nembus-hardening.conf >/dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
ChallengeResponseAuthentication no
EOF
sudo sshd -t && sudo systemctl reload ssh
```

---

## Step 5: Configure DNS (`nasli8.com`) & HTTPS (Nginx + Certbot)

### 5A. DNS Records (at your Domain Registrar / Route 53)
Point all three records to your EC2 Elastic IP (`<ELASTIC_IP>`):
| Type | Name | Value | TTL |
| :--- | :--- | :--- | :--- |
| `A` | `@` (`nasli8.com`) | `<ELASTIC_IP>` | 300 |
| `A` | `www` (`www.nasli8.com`) | `<ELASTIC_IP>` | 300 |
| `A` | `dev` (`dev.nasli8.com`) | `<ELASTIC_IP>` (or Dev EC2 IP) | 300 |

Verify propagation before issuing SSL certificates:
```bash
nslookup www.nasli8.com
nslookup dev.nasli8.com
```

### 5B. Enable Nginx Reverse Proxy & Issue Let's Encrypt TLS Certificates
On EC2 (`ssh nembus-ec2`):
```bash
sudo cp /tmp/nembus-ec2/nginx/nasli8.conf /etc/nginx/sites-available/nasli8.conf
sudo ln -sf /etc/nginx/sites-available/nasli8.conf /etc/nginx/sites-enabled/nasli8.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# Issue HTTPS certificates and auto-configure HTTP->HTTPS redirects
sudo certbot --nginx -d nasli8.com -d www.nasli8.com -d dev.nasli8.com --non-interactive --agree-tos -m admin@nasli8.com --redirect

# Verify auto-renewal timer
sudo certbot renew --dry-run
```

---

## Step 6: Configure EC2 `.env` Files & Verify Amazon RDS Connection

On EC2 (`ssh nembus-ec2`):
```bash
# 1. Copy docker-compose.yml & env templates
sudo cp /tmp/nembus-ec2/docker-compose.yml /opt/apps/nembus/prod/docker-compose.yml
sudo cp /tmp/nembus-ec2/.env.prod.example /opt/apps/nembus/prod/.env

sudo cp /tmp/nembus-ec2/docker-compose.yml /opt/apps/nembus/dev/docker-compose.yml
sudo cp /tmp/nembus-ec2/.env.dev.example /opt/apps/nembus/dev/.env

sudo chown -R deploy:deploy /opt/apps/nembus
sudo chmod 600 /opt/apps/nembus/prod/.env /opt/apps/nembus/dev/.env
```

Edit `/opt/apps/nembus/prod/.env` and `/opt/apps/nembus/dev/.env` with your real RDS endpoints, credentials, and generated secrets (`openssl rand -hex 32`).

**Test RDS Connectivity & Create Dev DB from EC2:**
```bash
psql "postgres://nembus_admin:<PASSWORD>@<RDS_ENDPOINT>:5432/nembus_master_prod?sslmode=require" -c "SELECT version();"
# If sharing 1 RDS instance initially, create the dev master DB:
psql "postgres://nembus_admin:<PASSWORD>@<RDS_ENDPOINT>:5432/nembus_master_prod?sslmode=require" -c "CREATE DATABASE nembus_master_dev;"
```

---

## Step 7: Configure GitHub Environments & Secrets

In GitHub → **Repository Settings → Environments**, create **two** environments:
1. **`development`** (no manual approval required — auto-deploys on push to `development`).
2. **`production`** (enable **Required reviewers** so Prod deploys require explicit approval before touching `www.nasli8.com`).

Add these **Secrets** to **both** `development` and `production` environments:

| Secret | Value |
| :--- | :--- |
| `EC2_HOST` | Elastic IP of the target EC2 (can be same IP for both if co-hosted, or separate IPs) |
| `EC2_USER` | `deploy` |
| `EC2_SSH_KEY` | Contents of `~/.ssh/nembus_github_deploy` (private key) |
| `GHCR_USER` | GitHub username with `read:packages` access |
| `GHCR_PAT` | Classic/Fine-grained PAT with `read:packages` |

And in **Repository Secrets** (for POS Desktop releases):
- `CLOUD_URL`: `https://www.nasli8.com`
- `RELEASE_API_SECRET` & `APP_UPDATE_CLIENT_KEY` matching `/opt/apps/nembus/prod/.env`.

---

## Step 8: First Deploy & Smoke Test

1. Merge `Sprint-v2-1226` into `development` (or run `Actions → Build & Deploy POS API Docker` & `Build & Deploy POS Web Docker` via `workflow_dispatch` → `development`).
2. Verify **Dev** (`dev.nasli8.com`):
   ```bash
   curl -fsS https://dev.nasli8.com/assets/env.js
   # Expected: window.__NEMBUS_ENV__ = { baseUrl: "https://dev.nasli8.com" };
   curl -I https://dev.nasli8.com/swagger/index.html
   ```
3. Once QA signs off on `dev.nasli8.com`, open a PR `development` → `main` and approve the `production` environment deployment.
4. Verify **Prod** (`www.nasli8.com`):
   ```bash
   curl -fsS https://www.nasli8.com/assets/env.js
   # Expected: window.__NEMBUS_ENV__ = { baseUrl: "https://www.nasli8.com" };
   curl -I https://www.nasli8.com/swagger/index.html
   ```
