#!/bin/sh
set -e


# Injection des secrets
DB_PASSWORD=$(cat /run/secrets/heatboard_db_password)
export DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:5432/${DB_NAME}"
export POOL_TOKEN=$(cat /run/secrets/heatboard_pool_token)
export SESSION_PASSWORD=$(cat /run/secrets/heatboard_session_password)
# Optionnel : sans clé, tous les endpoints /api/admin/* refusent les requêtes (401).
[ -f /run/secrets/heatboard_admin_api_key ] && export ADMIN_API_KEY=$(cat /run/secrets/heatboard_admin_api_key)
# Optionnel : sans token (ni AUTH_SERVICE_URL), les suppressions de compte ne sont pas suivies.
# Jamais dans config.js, qui est servi au navigateur.
if [ -f /run/secrets/deletion_token ]; then
  DELETION_TOKEN=$(cat /run/secrets/deletion_token)
  export DELETION_TOKEN
fi
export DISCORD_CLIENT_SECRET=$(cat /run/secrets/heatboard_discord_client_secret)
export NEXTAUTH_SECRET=$(cat /run/secrets/heatboard_nextauth_secret)

cat > public/config.js << CONF
window.__CONFIG__ = {
  BASE_URL: "${BASE_URL:-}",
  API_URL: "${API_URL:-}",
  HISTORY_API_URL: "${HISTORY_API_URL:-}",
  CKPOOL_API_URL: "${CKPOOL_API_URL:-}",
  BITCOIN_API_URL: "${BITCOIN_API_URL:-}",
  AUTH_URL: "${AUTH_URL:-}",
  AUTH_API_URL: "${AUTH_API_URL:-}",
};
CONF

echo "Applying migrations..."
until npx prisma migrate deploy; do
  echo "DB pas prête, retry..."
  sleep 2
done

echo "Migrations OK, starting..."
exec node server.js
