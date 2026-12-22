#!/usr/bin/env bash
# Execute the shipped client nginx config and ask what it actually answers.
#
# docker/nginx/default.conf.template is the only server block a deployment runs,
# but nothing executed it: the unit tests read it as text (client-nginx-csp
# checks the CSP placeholder; check-precompressed checks the .gz twins). A
# config that parses as text can still answer with a stale config.js, a
# cacheable one, or an uncompressed bundle -- each of which has reached
# production once. This builds the template into the nginx base image the
# Dockerfile uses, with the entrypoint rendering it exactly as at container
# start, and asks over TLS:
#
#   * /config.js sends Cache-Control: no-store, and the edge header too, so no
#     CDN (Cloudflare caches .js by extension) keeps a configuration nobody
#     deployed;
#   * a stale config.js.gz twin sitting next to it is NOT served to a browser
#     that accepts gzip (gzip_static must stay off for this location);
#   * the rest of the bundle is still served gzipped from its pre-built twin.
#
# Before any of that, the script pins the build-time invariants that make the
# image safe to ship at all: the non-root worker user, the absence of baked-in
# secrets, the security headers on every header-emitting location, the multi-
# stage build, and a /health location behind the Dockerfile HEALTHCHECK. Those
# checks need no daemon and run even on a bare checkout.
#
# SKIPS (exit 0, loudly) without docker, so it stays runnable on a bare
# checkout. Set PLEXICHAT_DOCKER_TEST=1 to make a missing daemon a failure; the
# `test:nginx_served_config` CI job supplies docker-in-docker and exports it.
set -uo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMPLATE="$REPO_DIR/docker/nginx/default.conf.template"
MAINCONF="$REPO_DIR/docker/nginx/nginx.conf"
DOCKERFILE="$REPO_DIR/Dockerfile"
DOCKERIGNORE="$REPO_DIR/.dockerignore"

PASS=0
FAIL=0
ok()  { PASS=$((PASS + 1)); echo "  PASS: $1"; }
bad() { FAIL=$((FAIL + 1)); echo "  FAIL: $1"; }

skip_or_fail() {
    if [ "${PLEXICHAT_DOCKER_TEST:-0}" = "1" ]; then
        echo "  FAIL: $1"
        echo "nginx-served-config checks: $PASS passed, $((FAIL + 1)) failed"
        exit 1
    fi
    echo "  SKIP: $1"
    echo "nginx-served-config checks: skipped"
    exit 0
}

echo "== client image: build/start invariants =="

# The image owns its main nginx.conf so the worker user cannot drift with a
# base image update. The master necessarily stays root (0600 private key,
# privileged ports); every request handler must not be.
if grep -Eq '^[[:space:]]*user[[:space:]]+nginx;' "$MAINCONF"; then
    ok "nginx workers run as the unprivileged nginx user"
else
    bad "nginx.conf does not drop workers to nginx"
fi
if grep -Fq 'COPY docker/nginx/nginx.conf /etc/nginx/nginx.conf' "$DOCKERFILE"; then
    ok "the image ships its own nginx.conf (worker user + server_tokens are pinned)"
else
    bad "the image still inherits nginx.conf from the base image"
fi
if grep -Eqi '^USER[[:space:]]+root' "$DOCKERFILE"; then
    bad "the Dockerfile sets USER root"
else
    ok "the Dockerfile does not set USER root"
fi

# No token, password, private key or env file may be baked into an image that
# is pushed to a registry. PLEXICHAT_CONNECT_SRC is a public origin, not a
# credential, and is the only ENV the image sets.
if grep -Eiq '(ENV|ARG)[[:space:]]+[A-Za-z0-9_]*(TOKEN|PASSWORD|SECRET|API_KEY|PRIVATE_KEY)' "$DOCKERFILE"; then
    bad "a credential-looking ENV/ARG is baked into the image"
else
    ok "no credential-looking ENV/ARG in the Dockerfile"
fi
if grep -Eiq '^COPY[[:space:]].*(\.env|privkey|\.pem|\.key)' "$DOCKERFILE"; then
    bad "the Dockerfile copies a secret file into an image layer"
else
    ok "the Dockerfile does not copy secret files into an image layer"
fi
for pattern in '.git' 'node_modules' '.env' '.env.*' '*.pem' '*.key'; do
    if grep -Fxq "$pattern" "$DOCKERIGNORE"; then
        ok ".dockerignore excludes $pattern"
    else
        bad ".dockerignore does not exclude $pattern"
    fi
done

# nginx drops inherited add_header directives in any location that sets its
# own, so every header-emitting location must repeat the full set. The server
# block plus /assets/, /config.js and the .html location = four each.
for header in Strict-Transport-Security X-Frame-Options X-Content-Type-Options Referrer-Policy Permissions-Policy Content-Security-Policy; do
    count="$(grep -c "add_header $header .* always;" "$TEMPLATE")"
    if [ "$count" -ge 4 ]; then
        ok "$header is re-applied in all $count header-emitting blocks"
    else
        bad "$header appears in only $count header-emitting blocks (expected >= 4)"
    fi
done
if grep -Fq "default-src 'none';" "$TEMPLATE" && grep -Fq "frame-ancestors 'none'" "$TEMPLATE"; then
    ok "the CSP denies by default and cannot be framed"
else
    bad "the CSP lost default-src 'none' or frame-ancestors 'none'"
fi
if grep -Fq 'connect-src ${PLEXICHAT_CONNECT_SRC};' "$TEMPLATE"; then
    ok "the CSP connect-src stays runtime-configurable"
else
    bad "the CSP connect-src was hard-coded again"
fi

# Neither base-uri nor form-action falls back to default-src, so a bare
# "default-src 'none'" does NOT block an injected <base> retargeting relative
# URLs or an injected <form> posting credentials off-origin. object-src does
# fall back, but only to whatever default-src later becomes, so it is pinned
# too. All three must be spelled out in every header-emitting block
# (locations with their own add_header lose the server-level set).
for token in "object-src 'none'" "base-uri 'none'" "form-action 'self'"; do
    count="$(grep -F -c "$token" "$TEMPLATE")"
    if [ "$count" -ge 4 ]; then
        ok "the CSP pins $token in all $count header-emitting blocks"
    else
        bad "the CSP $token appears in only $count blocks (expected >= 4)"
    fi
done

# Slowloris: a client that trickles request bytes must not pin a worker for the
# nginx default 60s per read. Both client-side read timeouts must be present and
# bounded (0 disables the guard, a large value reopens the window). These do not
# touch the 3600s proxy_*_timeout that long-lived WebSockets in /gateway need.
for directive in client_header_timeout client_body_timeout; do
    secs="$(grep -E "^[[:space:]]*${directive}[[:space:]]+[0-9]+s;" "$TEMPLATE" | head -n 1 | grep -oE '[0-9]+' | head -n 1)"
    if [ -n "$secs" ] && [ "$secs" -gt 0 ] && [ "$secs" -le 30 ]; then
        ok "$directive bounds slow request reads to ${secs}s"
    else
        bad "$directive is missing or too permissive (${secs:-none})"
    fi
done
if grep -Eq '^[[:space:]]*proxy_read_timeout[[:space:]]+3600s;' "$TEMPLATE" && \
   grep -Eq '^[[:space:]]*proxy_send_timeout[[:space:]]+3600s;' "$TEMPLATE"; then
    ok "the WebSocket upstream timeouts stay long despite the tightened client timeouts"
else
    bad "the /gateway WebSocket upstream timeouts were shortened with the client timeouts"
fi

if grep -Fq 'server_tokens off;' "$TEMPLATE" && grep -Fq 'server_tokens off;' "$MAINCONF"; then
    ok "the nginx version is hidden in both configs"
else
    bad "server_tokens off is missing"
fi

# Build deps belong to the builder stage only; the final stage is nginx + the
# built bundle + curl for the probe.
if grep -Eq '^FROM node:.* AS builder' "$DOCKERFILE" && grep -Eq '^FROM nginx:' "$DOCKERFILE"; then
    ok "the image is a multi-stage node build / nginx runtime"
else
    bad "the image is not a multi-stage build"
fi
final_stage="$(sed -n '/^FROM nginx:/,$p' "$DOCKERFILE")"
if printf '%s\n' "$final_stage" | grep -Eq 'npm (ci|install|run build)'; then
    bad "build dependencies leaked into the final stage"
else
    ok "no build steps run in the final stage"
fi
if grep -Fq 'COPY --from=builder /app/dist /usr/share/nginx/html' "$DOCKERFILE"; then
    ok "only build output is copied from the builder"
else
    bad "the final stage does not take the bundle from the builder"
fi

# A healthcheck against an SPA fallback always passes. It must hit an exact
# /health location that proxies to the same scaled backend upstream as /api/.
if grep -Eq '^HEALTHCHECK' "$DOCKERFILE" && grep -q '/health' "$DOCKERFILE"; then
    ok "the image has a HEALTHCHECK on /health"
else
    bad "the image has no /health HEALTHCHECK"
fi
if grep -Eq '^[[:space:]]*location = /health \{' "$TEMPLATE" && grep -Eq 'proxy_pass http://backend/health;' "$TEMPLATE"; then
    ok "/health proxies to the backend instead of the SPA fallback"
else
    bad "/health is not proxied to the backend"
fi
health_line="$(grep -n '^    location = /health {' "$TEMPLATE" | cut -d: -f1 | head -n 1)"
fallback_line="$(grep -n '^    location / {' "$TEMPLATE" | cut -d: -f1 | head -n 1)"
if [ -n "$health_line" ] && [ -n "$fallback_line" ] && [ "$health_line" -lt "$fallback_line" ]; then
    ok "/health is matched before the SPA fallback"
else
    bad "/health is shadowed by the SPA fallback"
fi
if grep -Fq 'try_files $uri $uri/ /index.html;' "$TEMPLATE"; then
    ok "the SPA fallback is still present for client-side routes"
else
    bad "the SPA fallback was lost"
fi
if grep -Eq '^[[:space:]]*gzip on;' "$TEMPLATE" && grep -Eq '^[[:space:]]*gzip_static on;' "$TEMPLATE"; then
    ok "gzip and pre-compressed gzip_static are enabled"
else
    bad "gzip compression was disabled"
fi

if [ "$FAIL" -ne 0 ]; then
    echo ""
    echo "nginx-served-config checks: $PASS passed, $FAIL failed"
    exit 1
fi

echo "== client nginx: the shipped server block, executed =="

command -v docker >/dev/null 2>&1 || skip_or_fail "docker is not installed"
docker info >/dev/null 2>&1 || skip_or_fail "no docker daemon to build the nginx image on"
command -v openssl >/dev/null 2>&1 || skip_or_fail "openssl is needed to issue the throwaway TLS certificate"
command -v gzip >/dev/null 2>&1 || skip_or_fail "gzip is needed to fabricate the pre-built twins"
[ -f "$TEMPLATE" ] || { bad "the client nginx template is missing: $TEMPLATE"; exit 1; }

WORK="$(mktemp -d)"
PROJECT="nginx-served-config-$$"
IMAGE="plexichat/nginx-served-config:test"

cleanup() {
    docker rm -f "$PROJECT" >/dev/null 2>&1
    docker rmi -f "$IMAGE" >/dev/null 2>&1
    rm -rf "$WORK"
}
trap cleanup EXIT

mkdir -p "$WORK/nginx" "$WORK/certs" "$WORK/www/assets"
cp "$TEMPLATE" "$WORK/nginx/default.conf.template"

openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
    -keyout "$WORK/certs/privkey.pem" -out "$WORK/certs/fullchain.pem" \
    -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
    >/dev/null 2>&1 || { bad "could not issue the throwaway TLS certificate"; }

# The runtime config a deploy writes, plus the stale twin a precompressed build
# used to leave behind (the exact shape of the a.1.0-124 incident).
printf 'window.PLEXICHAT_CONFIG = {\n  serverUrl: "",\n  version: '\''a.1.0-133'\'',\n};\n' \
    > "$WORK/www/config.js"
printf '<!doctype html><title>spa</title>\n' > "$WORK/www/index.html"
printf 'window.PLEXICHAT_CONFIG = {\n  serverUrl: "",\n  version: '\''a.1.0-124'\'',\n};\n' \
    | gzip -c > "$WORK/www/config.js.gz"

# A bundle asset with a valid pre-built twin, so the suite can prove the
# compressible path is still compressed after the /config.js exception.
asset='console.log("plexichat");'"$(printf '0%.0s' $(seq 1 1200))"
printf '%s\n' "$asset" > "$WORK/www/assets/app-abc123.js"
gzip -c "$WORK/www/assets/app-abc123.js" > "$WORK/www/assets/app-abc123.js.gz"

cat > "$WORK/Dockerfile" <<'CONF'
FROM nginx:stable-alpine
ENV PLEXICHAT_CONNECT_SRC="'self'"
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY certs/ /etc/nginx/certs/
COPY www/ /usr/share/nginx/html/
CONF

if ! build_out="$( docker build -t "$IMAGE" "$WORK" 2>&1 )"; then
    bad "the image did not build: ${build_out##*$'\n'}"
    echo ""
    echo "nginx-served-config checks: $PASS passed, $FAIL failed"
    exit 1
fi

# The shipped block proxies to `backend`, and nginx resolves that upstream name
# at start-up; --add-host satisfies the lookup without a second container.
if ! docker run -d --name "$PROJECT" --add-host backend:127.0.0.1 "$IMAGE" >/dev/null 2>&1; then
    bad "the container did not start"
    docker logs "$PROJECT" 2>&1 | tail -n 5
    echo ""
    echo "nginx-served-config checks: $PASS passed, $FAIL failed"
    exit 1
fi

ready=false
for _ in $(seq 1 60); do
    if docker exec "$PROJECT" curl -ksS --max-time 2 -o /dev/null https://127.0.0.1/config.js 2>/dev/null; then
        ready=true
        break
    fi
    sleep 1
done
if [ "$ready" != true ]; then
    bad "nginx never answered on https://127.0.0.1/config.js"
    docker logs "$PROJECT" 2>&1 | tail -n 10
fi

headers="$(docker exec "$PROJECT" curl -ksS -o /dev/null -D - \
    https://127.0.0.1/config.js 2>/dev/null | tr -d '\r')"
if printf '%s\n' "$headers" | grep -qi '^cache-control:[[:space:]]*no-store'; then
    ok "/config.js sends Cache-Control: no-store"
else
    bad "/config.js is cacheable (got: $(printf '%s\n' "$headers" | grep -i '^cache-control:' || echo '<no cache-control>'))"
fi
if printf '%s\n' "$headers" | grep -qi '^cloudflare-cdn-cache-control:[[:space:]]*no-store'; then
    ok "/config.js sends an edge no-store header"
else
    bad "/config.js does not stop an edge cache from storing it"
fi

# Prove the directives survive rendering + execution, not just a text grep.
if printf '%s\n' "$headers" | grep -i '^content-security-policy:' | \
   grep -Fq "base-uri 'none'; form-action 'self'"; then
    ok "the served CSP header carries base-uri 'none' and form-action 'self'"
else
    bad "the served CSP header lost base-uri/form-action: $(printf '%s\n' "$headers" | grep -i '^content-security-policy:' || echo '<no CSP>')"
fi
if printf '%s\n' "$headers" | grep -i '^content-security-policy:' | \
   grep -Fq "object-src 'none'"; then
    ok "the served CSP header pins object-src 'none'"
else
    bad "the served CSP header lost object-src 'none'"
fi

# The server-level SPA CSP is inherited by the backend proxy locations unless
# the map resolves it to an empty value there. Two CSP headers are enforced as
# an intersection, so the static `script-src 'self'` would block the backend's
# per-response nonce scripts on /docs, /redoc and /admin. The upstream is not
# running in this container, so the proxied request answers 502 -- and must
# still carry no CSP at all.
proxy_headers="$(docker exec "$PROJECT" curl -ksS -o /dev/null -D - \
    https://127.0.0.1/docs/api 2>/dev/null | tr -d '\r')"
if printf '%s\n' "$proxy_headers" | grep -qi '^content-security-policy:'; then
    bad "/docs/api inherits the static SPA CSP (it would intersect the backend nonce policy): $(printf '%s\n' "$proxy_headers" | grep -i '^content-security-policy:')"
else
    ok "/docs/api carries no nginx CSP, so the backend nonce policy is not intersected"
fi

# gzip_static off: a gzip-capable browser must get the deployed file, not the
# twin. This is the whole point of the location being special-cased.
body="$(docker exec "$PROJECT" curl -ksS --compressed https://127.0.0.1/config.js 2>/dev/null)"
version="$(printf '%s\n' "$body" | sed -n "s/^[[:space:]]*version:[[:space:]]*[\"']\([^\"']*\)[\"'].*/\1/p" | head -n 1)"
if [ "$version" = "a.1.0-133" ]; then
    ok "a stale config.js.gz twin is not served (got 'a.1.0-133', not 'a.1.0-124')"
else
    bad "a gzip-capable browser was served the stale twin (got '${version:-<none>}')"
fi

# The exception must stay an exception: assets still come from their pre-built
# twin, so the fix does not quietly uncompress the bundle.
asset_headers="$(docker exec "$PROJECT" curl -ksS -o /dev/null -D - \
    --compressed https://127.0.0.1/assets/app-abc123.js 2>/dev/null | tr -d '\r')"
if printf '%s\n' "$asset_headers" | grep -qi '^content-encoding:[[:space:]]*gzip'; then
    ok "bundle assets are still served from their pre-built gzip twin"
else
    bad "bundle assets are served uncompressed (gzip_static is off too broadly)"
fi

echo ""
echo "nginx-served-config checks: $PASS passed, $FAIL failed"
exit "$([ "$FAIL" -eq 0 ] && echo 0 || echo 1)"
