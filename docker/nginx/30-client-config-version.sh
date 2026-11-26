#!/bin/sh
# Keep the served /config.js version in step with the image that serves it.
#
# docker-compose bind-mounts the deployment's docker/runtime/client-config.js
# over /usr/share/nginx/html/config.js. That file belongs to the host, so
# nothing in it is regenerated from the image: a manual
# `docker compose pull client && docker compose up -d client` leaves the
# previous release's version in the file the app reports as its own.
# app.plexichat.com answered "1.0.0a136" from a container running 1.0.0a137,
# and version negotiation then told users a136 was current. deploy.sh corrects
# the file after a deploy it performed itself; this runs on every container
# start, including the manual path.
#
# The image's own version is baked at build time from package.json into
# /usr/share/nginx/html/.client-version.
set -eu

html="${PLEXICHAT_HTML_DIR:-/usr/share/nginx/html}"
config="${html}/config.js"
version_file="${html}/.client-version"

if [ ! -f "${config}" ] || [ ! -f "${version_file}" ]; then
    exit 0
fi

want="$(cat "${version_file}")"
current="$(sed -n "s/^[[:space:]]*version:[[:space:]]*['\"]\([^'\"]*\)['\"].*/\1/p" "${config}" | head -n 1)"

# Nothing to do when the file carries no version line (an operator may have
# written a config without one) or already names this image.
if [ -z "${want}" ] || [ -z "${current}" ] || [ "${current}" = "${want}" ]; then
    exit 0
fi

tmp="$(mktemp)"
sed "s/^\([[:space:]]*version:[[:space:]]*\)['\"][^'\"]*['\"]/\1'${want}'/" "${config}" > "${tmp}"

# Write through the existing file rather than replacing it: a bind mount
# follows the inode, so `sed -i` (a new inode) would leave the container
# serving the old bytes until the next restart -- the same trap that made a
# corrected deploy look successful and change nothing.
if ! cat "${tmp}" > "${config}" 2>/dev/null; then
    rm -f "${tmp}"
    echo "client-config: ${config} is not writable; still advertises ${current} (this image is ${want})." >&2
    echo "client-config: make the mounted file writable, or let deploy.sh regenerate it." >&2
    exit 0
fi
rm -f "${tmp}"

echo "client-config: version ${current} -> ${want} (the image serving it)"
