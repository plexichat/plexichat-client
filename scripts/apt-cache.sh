#!/bin/sh
# Reuse apt package lists and archives from GitLab's cache.
#
# Every CI job here runs in a fresh node:22-slim container, so apt was
# downloading its indexes and .deb files again for git, python3-venv, zip and
# friends: 7-95s per job, on every pipeline, for the same handful of packages
# the backend already caches. The paths below live under $CI_PROJECT_DIR and are
# archived by the job's GitLab cache; this helper copies them into apt's roots
# before installing and back after, and only refreshes the indexes when the
# restored ones are missing or stale.
#
# Usage from a before_script:
#   . scripts/apt-cache.sh
#   apt_install git python3-venv
#   apt_upgrade_install python3-venv git   # upgrades too, once the index is a day old
#
# It must run as root, which the Docker executor does by default.

APT_CACHE_DIR="${CI_PROJECT_DIR:-$(pwd)}/.cache/apt"
APT_LISTS_DIR=/var/lib/apt/lists
APT_ARCHIVES_DIR=/var/cache/apt/archives
# Indexes older than this are refreshed even when the cache restored them: a
# stale index fails an install whose packages have moved on, which the retry in
# apt_install would pay for anyway.
APT_MAX_AGE_HOURS=${APT_MAX_AGE_HOURS:-6}
# How old the restored index may be before apt_upgrade_install also refreshes
# it and applies the base image's pending upgrades. A day, not the six hours
# above: the upgrades themselves are what cost lint:pre-commit most of its apt
# time (40-50s of a 54s step, re-unpacking perl-base over an identical
# perl-base), and a Debian base image on a release line moves every few weeks,
# so re-applying the same upgrade on every pipeline bought nothing.
APT_UPGRADE_MAX_AGE_HOURS=${APT_UPGRADE_MAX_AGE_HOURS:-24}

apt_cache_restore() {
    mkdir -p "$APT_LISTS_DIR" "$APT_ARCHIVES_DIR/partial" \
        "$APT_CACHE_DIR/lists" "$APT_CACHE_DIR/archives"

    if [ -d "$APT_CACHE_DIR/lists" ]; then
        find "$APT_CACHE_DIR/lists" -mindepth 1 -maxdepth 1 \
            ! -name lock ! -name partial ! -name auxfiles \
            -exec cp -a {} "$APT_LISTS_DIR/" \;
    fi
    if [ -d "$APT_CACHE_DIR/archives" ]; then
        find "$APT_CACHE_DIR/archives" -maxdepth 1 -name '*.deb' \
            -exec cp -a {} "$APT_ARCHIVES_DIR/" \;
    fi
}

apt_cache_save() {
    mkdir -p "$APT_CACHE_DIR/lists" "$APT_CACHE_DIR/archives"
    find "$APT_LISTS_DIR" -mindepth 1 -maxdepth 1 \
        ! -name lock ! -name partial ! -name auxfiles \
        -exec cp -a {} "$APT_CACHE_DIR/lists/" \;
    find "$APT_ARCHIVES_DIR" -maxdepth 1 -name '*.deb' \
        -exec cp -a {} "$APT_CACHE_DIR/archives/" \;
}

# True when the restored indexes cannot be trusted: none at all, or none
# younger than $1 hours (APT_MAX_AGE_HOURS when called without an argument).
apt_index_older_than() {
    find "$APT_LISTS_DIR" -maxdepth 1 -name '*_Packages*' \
        -newermt "-${1} hours" -print -quit 2>/dev/null | grep -q . && return 1
    return 0
}

apt_index_stale() {
    apt_index_older_than "$APT_MAX_AGE_HOURS"
}

apt_install() {
    apt_cache_restore

    if apt_index_stale; then
        apt-get update -qq
    fi

    if ! apt-get install -y -qq --no-install-recommends "$@"; then
        # A restored index can be stale or a cached package can be gone;
        # refresh once and retry before failing the job.
        apt-get update -qq
        apt-get install -y -qq --no-install-recommends "$@"
    fi

    apt_cache_save
}

apt_upgrade_install() {
    apt_cache_restore

    # Refresh and upgrade only when the cached index has aged past the window.
    # Neither step can be cached away: `apt-get update` consults the network for
    # the index whatever the cache holds, and `apt-get upgrade` re-applies the
    # base image's pending packages on every run (perl-base over an identical
    # perl-base, ~40s in lint:pre-commit). Skipping both while the index is
    # younger than APT_UPGRADE_MAX_AGE_HOURS keeps the job's packages installed
    # and the base image on the same upgrade schedule either way.
    if apt_index_older_than "$APT_UPGRADE_MAX_AGE_HOURS"; then
        apt-get update -qq
        apt-get upgrade -y -qq
    else
        echo "apt: indexes younger than ${APT_UPGRADE_MAX_AGE_HOURS}h; skipping update and base-image upgrade" >&2
    fi

    if ! apt-get install -y -qq --no-install-recommends "$@"; then
        # A restored index can be stale or a cached package can be gone;
        # refresh once and retry before failing the job.
        apt-get update -qq
        apt-get install -y -qq --no-install-recommends "$@"
    fi

    apt_cache_save
}
