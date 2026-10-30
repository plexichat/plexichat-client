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
# SKIPS (exit 0, loudly) without docker, so it stays runnable on a bare
# checkout. Set PLEXICHAT_DOCKER_TEST=1 to make a missing daemon a failure; the
# `test:nginx_served_config` CI job supplies docker-in-docker and exports it.
set -uo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMPLATE="$REPO_DIR/docker/nginx/default.conf.template"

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
