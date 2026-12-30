/**
 * The client nginx CSP baseline and its inheritance boundary.
 *
 * Two independent regressions are pinned here:
 *
 * 1. Every CSP this image ships must spell out `object-src 'none'` and a
 *    restrictive `base-uri`. Neither is guaranteed by `default-src`: object
 *    loading would fall back to whatever default-src later allows, and
 *    base-uri has no fallback at all, so an injected <base> could retarget
 *    every relative URL.
 *
 * 2. The server-level SPA policy is inherited by the backend proxy
 *    locations. Browsers enforce each CSP header separately, so the static
 *    `script-src 'self' https://cdn.jsdelivr.net` intersects the backend's
 *    per-response nonce policy for /docs, /redoc and /admin and blocks the
 *    nonce'd inline bootstrap even though the backend admits it. The map must
 *    resolve the inherited header to an empty value on exactly the proxied
 *    paths (nginx does not emit an add_header with an empty value).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = readFileSync(join(ROOT, 'docker/nginx/default.conf.template'), 'utf8');
const EXAMPLE = readFileSync(join(ROOT, 'nginx.conf.example'), 'utf8');

function directives(csp) {
    const parsed = new Map();
    for (const chunk of csp.split(';')) {
        const tokens = chunk.trim().split(/\s+/);
        if (tokens[0]) parsed.set(tokens[0].toLowerCase(), tokens.slice(1));
    }
    return parsed;
}

function addHeaderCspValues(config) {
    return [...config.matchAll(/add_header Content-Security-Policy "([^"]*)"/g)].map(
        (match) => match[1],
    );
}

function parseMap(config) {
    const block = config.match(/map \$uri \$plexichat_static_csp \{([\s\S]*?)\n\}/);
    assert.ok(block, 'the static CSP map is missing');
    const entries = [];
    for (const raw of block[1].split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const match = line.match(/^(default|~\S+)\s+"(.*)";$/);
        assert.ok(match, `unparsable map entry: ${line}`);
        entries.push({ pattern: match[1], value: match[2] });
    }
    return entries;
}

const MAP = parseMap(TEMPLATE);

function mappedCsp(path) {
    for (const { pattern, value } of MAP) {
        if (pattern === 'default') continue;
        if (new RegExp(pattern.slice(1)).test(path)) return value;
    }
    return MAP.find(({ pattern }) => pattern === 'default').value;
}

test('every shipped CSP pins object-src none and base-uri', () => {
    const policies = [
        ...MAP.map(({ value }) => value).filter(Boolean),
        ...addHeaderCspValues(TEMPLATE),
        ...addHeaderCspValues(EXAMPLE),
    ];
    assert.ok(policies.length >= 5, 'expected the map, the template locations and the example');
    for (const csp of policies) {
        const parsed = directives(csp);
        assert.deepEqual(parsed.get('object-src'), ["'none'"], csp);
        const baseUri = parsed.get('base-uri');
        assert.ok(baseUri, `base-uri is missing: ${csp}`);
        for (const source of baseUri) {
            assert.ok(["'none'", "'self'"].includes(source), `base-uri ${source}: ${csp}`);
        }
    }
});

test('script-src stays same-origin: no CDN host, wildcard, inline or eval', () => {
    // jsQR is bundled from node_modules (src/js/friends/qr.js imports 'jsqr'),
    // so nothing the app ships needs a third-party script host. A stale
    // https://cdn.jsdelivr.net entry would let any script served there execute
    // in the app origin even though the app never loads one.
    const policies = [
        ...MAP.map(({ value }) => value).filter(Boolean),
        ...addHeaderCspValues(TEMPLATE),
        ...addHeaderCspValues(EXAMPLE),
    ];
    for (const csp of policies) {
        const scriptSrc = directives(csp).get('script-src');
        assert.ok(scriptSrc, `script-src is missing: ${csp}`);
        assert.deepEqual(scriptSrc, ["'self'"], `script-src must stay same-origin only: ${csp}`);
    }
});

test('the server-level CSP is the mapped variable, not a literal', () => {
    assert.match(
        TEMPLATE,
        /add_header Content-Security-Policy \$plexichat_static_csp always;/,
        'the server-level CSP must go through the map so proxy locations can suppress it',
    );
});

test('proxied paths inherit no nginx CSP, so the backend nonce policy is not intersected', () => {
    for (const path of [
        '/api/v1/users',
        '/health',
        '/docs',
        '/docs/api',
        '/redoc',
        '/admin/login',
        '/gateway',
        '/openapi.json',
    ]) {
        assert.equal(mappedCsp(path), '', `${path} must not receive the static SPA CSP`);
    }
});

test('static paths keep the hardened SPA CSP', () => {
    for (const path of ['/', '/index.html', '/app.html', '/assets/app-abc123.js', '/config.js']) {
        const csp = mappedCsp(path);
        assert.match(csp, /default-src 'none'/, path);
        assert.match(csp, /object-src 'none'/, path);
    }
});
