#!/usr/bin/env bash

# ==============================================================================
# deploy.sh
# Core atomic release deployment
# ==============================================================================

cd "$(dirname "${BASH_SOURCE[0]}")/.."
source deploy/lib/common.sh
source deploy/lib/env.sh
source deploy/lib/postgres.sh
source deploy/lib/pm2.sh
source deploy/lib/health.sh
source deploy/lib/backup.sh
source deploy/lib/nginx.sh

require_root
acquire_lock

log_header "VegaMart Deployment"

load_env
validate_env

timestamp=$(date +"%Y%m%d-%H%M%S")
git_sha=$(git rev-parse --short HEAD)
release_id="${timestamp}-${git_sha}"
release_dir="/opt/vegamart/releases/$release_id"
current_link="/opt/vegamart/current"
shared_dir="/opt/vegamart/shared"

log_info "Creating new release: $release_id"
mkdir -p "/opt/vegamart/releases"
cp -r . "$release_dir"
chown -R vegamart:vegamart "$release_dir"

distribute_env "$release_dir"

# Backend Build (install lockfile devDependencies for prisma/tsc, then prune after migrations)
log_info "Installing backend dependencies and building..."
su - vegamart -c "cd $release_dir/backend && npm ci --no-audit --no-fund"
su - vegamart -c "cd $release_dir/backend && npm run prisma:generate"
su - vegamart -c "cd $release_dir/backend && npm run build"

# Frontend Build (Node SSR preset for PM2 runtime; fallback handles npm 10 optional peerDep quirk on unstorage/lru-cache)
log_info "Installing frontend dependencies and building..."
su - vegamart -c "cd $release_dir/gali-connect-main && (npm ci --no-audit --no-fund || npm install --no-audit --no-fund)"
su - vegamart -c "cd $release_dir/gali-connect-main && NITRO_PRESET=node-server npm run build"

# Mandatory Database Backup before migrating existing database
if [[ -L "$current_link" ]]; then
    if ! create_backup; then
        log_error "Aborting deployment: mandatory pre-migration database backup failed."
        release_lock
        exit 1
    fi
fi

# Migrations (non-destructive; skips seed on existing populated databases)
run_migrations "$release_dir"

# Prune backend devDependencies after build and Prisma migrations complete
log_info "Pruning backend development dependencies for production runtime..."
su - vegamart -c "cd $release_dir/backend && npm prune --omit=dev"

# Copy ecosystem template
cp deploy/templates/ecosystem.config.js "$release_dir/ecosystem.config.js"
chown vegamart:vegamart "$release_dir/ecosystem.config.js"

# Switch release
log_info "Switching active release..."
ln -sfn "$release_dir" "$current_link"
chown -h vegamart:vegamart "$current_link"

# Ensure Nginx config is up to date based on env
configure_nginx "${VEGAMART_DOMAIN}"

# Restart services
restart_pm2 "$current_link"

# Selectively invalidate catalog/vendor/category Redis caches (never FLUSHALL)
if command -v redis-cli >/dev/null 2>&1 && [[ -n "${REDIS_URL:-}" ]]; then
    log_info "Invalidating catalog Redis cache namespaces..."
    for pattern in "vendors:*" "vendor:*" "products:*" "product:*" "categories:*" "category:*"; do
        redis-cli -u "$REDIS_URL" --scan --pattern "$pattern" | xargs -r redis-cli -u "$REDIS_URL" del >/dev/null 2>&1 || true
    done
fi

# Verify health
log_info "Running post-deployment health checks..."
if post_deploy_health_check; then
    log_success "Deployment $release_id active and healthy!"
else
    log_error "Deployment unhealthy. You may need to rollback."
    log_info "To rollback, run: sudo vegamart rollback"
    exit 1
fi

release_lock
