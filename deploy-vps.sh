#!/usr/bin/env bash
# ONNO AI — VPS deploy/update script (run on the Hetzner server as root)
# First run:  git clone https://github.com/rifat2654/OnnoAI.git && cd OnnoAI && cp .env.example .env (fill it) && bash deploy-vps.sh
# Updates:    bash deploy-vps.sh   (pulls latest code, rebuilds, restarts; data volume is preserved)
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
fi

git pull --ff-only || true

if [ ! -f .env ]; then
  echo "ERROR: .env missing. Copy .env.example to .env and fill BOT_TOKEN, BOT_USERNAME, OWNER_TELEGRAM_IDS, ADMIN_SECRET first."
  exit 1
fi

docker compose up -d --build
docker compose ps
echo "Health check:"
sleep 3
curl -s http://localhost:8080/health || true
echo
echo "Done. Logs: docker compose logs -f onno-ai"
