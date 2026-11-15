#!/usr/bin/env node
/**
 * Release version consistency check.
 *
 * A release tag is only meaningful if the tree agrees with it. The image stamps
 * public/config.js from package.json, every page cache-busts /config.js with a
 * literal, and the API client falls back to a literal when the injected config
 * is missing. Nothing compared those, so a tag cut without touching the tree
 * published a client that reported the previous version -- and the reverse, a
 * bump committed without a tag, published nothing at all.
 *
 * With no arguments this checks only that the literals agree with each other,
 * which is what the pre-commit hook runs. CI passes $CI_COMMIT_TAG on tag
 * pipelines, where it also asserts the tag names that version and looks like a
 * release tag.
 *
 *   node scripts/check-release-version.mjs
 *   node scripts/check-release-version.mjs --tag 1.0.0a140
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** PEP 440 style: 1.0.0, 1.0.0a140, 1.0.0b3, 1.0.0rc1. */
const TAG_PATTERN = /^\d+\.\d+\.\d+(?:[abrc]\d+)?$/;
const HERE = dirname(fileURLToPath(import.meta.url));

const flag = (name) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? undefined : process.argv[index + 1];
};

const root = resolve(flag('root') ?? join(HERE, '..'));
// A leading "v" is a convention some release tools add; the version it names is
// the same one.
const tag = (flag('tag') ?? process.env.CI_COMMIT_TAG ?? '').replace(/^v/, '');

const read = (relative) => {
    try {
        return readFileSync(join(root, relative), 'utf8');
    } catch {
        return null;
    }
};

const claims = [];
const claim = (source, version) => {
    if (typeof version === 'string' && version.length > 0) {
        claims.push({ source, version });
    }
};

const manifest = read('package.json');
if (manifest === null) {
    console.error(`FAIL: no package.json under ${root}`);
    process.exit(1);
}
const version = JSON.parse(manifest).version;
if (typeof version !== 'string' || version.length === 0) {
    console.error('FAIL: package.json has no version');
    process.exit(1);
}
claim('package.json version', version);

const lock = read('package-lock.json');
if (lock !== null) {
    const parsed = JSON.parse(lock);
    claim('package-lock.json version', parsed.version);
    claim('package-lock.json packages[""].version', parsed.packages?.['']?.version);
}

const config = read('public/config.js');
claim(
    'public/config.js version',
    config?.match(/^\s*version:\s*"([^"]*)"/m)?.[1],
);

const core = read('src/js/api/core.js');
claim(
    'src/js/api/core.js version fallback',
    core?.match(/clientVersion\s*=[^;]*?\|\|\s*"([^"]*)"/)?.[1],
);

try {
    const pages = readdirSync(join(root, 'src'))
        .filter((file) => file.endsWith('.html'))
        .sort();
    for (const page of pages) {
        const html = read(join('src', page));
        for (const match of html.matchAll(/\/config\.js\?v=([^"'&\s]+)/g)) {
            claim(`${page} /config.js cache buster`, match[1]);
        }
    }
} catch {
    // Fixtures in the unit test carry no src tree; package.json is the claim
    // that must always exist.
}

const failures = [];
for (const { source, version: claimed } of claims) {
    if (claimed !== version) {
        failures.push(`${source} says ${claimed}, package.json says ${version}`);
    }
}

if (tag) {
    if (!TAG_PATTERN.test(tag)) {
        failures.push(
            `tag ${tag} is not a release tag (expected something like 1.0.0a140)`,
        );
    } else if (tag !== version) {
        failures.push(
            `tag ${tag} does not match the tree's version ${version} -- bump the tree or move the tag`,
        );
    }
}

if (failures.length > 0) {
    console.error('FAIL: release versions disagree:');
    for (const failure of failures) {
        console.error(`  - ${failure}`);
    }
    console.error('');
    console.error(
        'Change every file above together, and cut the tag for the version in the tree.',
    );
    process.exit(1);
}

const suffix = tag ? ` and matches tag ${tag}` : '';
console.log(
    `release version ${version} agrees across ${claims.length} claim(s)${suffix}`,
);
