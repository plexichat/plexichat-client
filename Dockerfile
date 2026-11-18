# Node 20 is end-of-life and has no fix for CVE-2026-111497 (the Brotli
# decoder out-of-bounds write, "Brotli2Shell"): Node's release lines that
# reached end of support, 20 among them, get no patched build. 22.23.4 is the
# first fixed release of this line, and it is the major the unit tests run on
# (NODE_IMAGE in .gitlab-ci.yml), so the bundle is built by the same toolchain
# that is tested.
#
# Base image currency checked 2026-11-18 against the registry: node:22-alpine
# resolves to Node v22.23.4 / npm 10.9.9 on Alpine 3.24.3 -- the patched line,
# not an EOL tag. The floating tag is intentional: it keeps receiving fixes on
# the 22 line. Pinning to a digest would freeze a security fix in place and
# silently stop doing so when a newer patched build is published.
FROM node:22-alpine AS builder

WORKDIR /app
COPY package*.json /app/
RUN npm ci --legacy-peer-deps
COPY . /app
RUN npm run build
# The version this bundle carries, read from the same package.json the build
# and the release tag use. The entrypoint compares a bind-mounted runtime
# config against it (see docker/nginx/30-client-config-version.sh).
RUN node -p "require('./package.json').version" > /app/VERSION

# Base image currency checked 2026-11-18 against the registry: nginx:stable-alpine
# resolves to nginx 1.30.6 on Alpine 3.24.3. As with the builder, the floating
# stable tag is deliberate so patched rebuilds are picked up.
FROM nginx:stable-alpine

# curl pulls brotli-libs, which the base image pins below the release that fixes
# CVE-2026-111497 (alpine 3.24 has 1.2.1-r0, the image ships 1.2.0-r1). Nothing
# in this container decompresses Brotli -- nginx has no brotli module here and
# the only curl call is the container healthcheck against our own backend -- so
# this closes a scanner finding on an unreachable decoder, not a live path.
RUN apk add --no-cache curl "brotli-libs>=1.2.1"

# The base image's default nginx.conf already drops workers to `nginx`, but it
# is inherited from the base image and can change without this repo noticing.
# Ship it ourselves so the non-root worker invariant and `server_tokens off`
# (no version leak in headers or error pages) are pinned by this image.
# The master must stay root: it reads /etc/nginx/certs/privkey.pem, which the
# cert-init job writes mode 0600 root:root, and binds the privileged 80/443
# ports in the default compose deployment. Workers -- every request handler --
# run as the unprivileged `nginx` user (see the `user` directive in the file).
COPY docker/nginx/nginx.conf /etc/nginx/nginx.conf

# Rendered to /etc/nginx/conf.d/default.conf by the base image's
# /docker-entrypoint.d/20-envsubst-on-templates.sh before nginx starts, so
# operators can widen the CSP connect-src to a cross-origin API host without
# rebuilding the image. The default keeps the historical same-origin policy.
ENV PLEXICHAT_CONNECT_SRC="'self'"
COPY docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html
COPY --from=builder /app/VERSION /usr/share/nginx/html/.client-version
# Runs from the base image's entrypoint before nginx starts, so a container
# started by `docker compose up` (not just by deploy.sh) keeps the mounted
# docker/runtime/client-config.js naming the version that is actually served.
COPY docker/nginx/30-client-config-version.sh /docker-entrypoint.d/30-client-config-version.sh
RUN chmod +x /docker-entrypoint.d/30-client-config-version.sh

EXPOSE 80
EXPOSE 443

# Liveness of the perimeter itself: /health is an exact nginx location that
# proxies to the same `upstream backend` as /api/, so a dead or overloaded
# backend replica set marks this client unhealthy too. `-k` is required for the
# self-signed certificate the cert-init job generates on first boot; `-f`
# makes a backend 5xx a failed probe. curl is installed above and is the only
# extra runtime dependency the final image carries.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -kfsS -o /dev/null https://127.0.0.1/health || exit 1

CMD ["nginx", "-g", "daemon off;"]
