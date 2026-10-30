/**
 * `/config.js` must always be the file on disk, never a build-time twin.
 *
 * The client image ships a build template of `config.js`, and docker-compose
 * overlays the deployment's own `docker/runtime/client-config.js` on top of it
 * at container start. `gzip_static on` ignored that: it answered `/config.js`
 * with the `config.js.gz` written at build time whenever the browser sent
 * `Accept-Encoding: gzip`, so the served bytes were the template's — version
 * and all. app.plexichat.com served `version: "a.1.0-124"` from a container
 * running a.1.0-131 that way, while the file on disk said 131, which is why a
 * version correction looked successful and changed nothing for users.
 *
 * Three independent guards keep that from coming back, and all are pinned here:
 * the nginx location disables `gzip_static`, the precompressor never writes a
 * twin for the file in the first place, and the location is marked `no-store`
 * so no cache in front of it can hold a configuration that has been replaced.
 *
 * Run with: node --test tests/unit/client-config-js-serving.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { NO_TWIN, precompressDir } = require('../../scripts/precompress.cjs');
const { checkDir } = require('../../scripts/check-precompressed.cjs');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = join(ROOT, 'docker/nginx/default.conf.template');

const CONFIG_JS = `window.PLEXICHAT_CONFIG = {\n  serverUrl: "",\n  version: "${'a'.repeat(1200)}"\n};\n`;

/** The `location = /config.js { ... }` block, or null when it is gone. */
function configLocation(template) {
    const start = template.indexOf('location = /config.js {');
    if (start === -1) return null;
    const end = template.indexOf('\n    }', start);
    return template.slice(start, end === -1 ? undefined : end);
}

test('the nginx location for /config.js disables gzip_static', () => {
    const block = configLocation(readFileSync(TEMPLATE, 'utf8'));
    assert.ok(block, 'the exact-match location for /config.js must exist');
    assert.match(
        block,
        /^\s*gzip_static off;/m,
        'gzip_static would serve the build-time config.js.gz instead of the overlaid file',
    );
});

test('/config.js is uncacheable, at the CDN and in the browser', () => {
    const block = configLocation(readFileSync(TEMPLATE, 'utf8'));
    assert.ok(block, 'the exact-match location for /config.js must exist');
    assert.match(
        block,
        /^\s*add_header Cache-Control "no-store" always;/m,
        'the runtime config changes without its URL changing; caches must not store it',
    );
    assert.match(
        block,
        /^\s*add_header Cloudflare-CDN-Cache-Control "no-store" always;/m,
        'our edge caches .js by extension, so tell it the edge TTL is zero too',
    );
    // `no-cache` is what broke production: Cloudflare stored the response and
    // rewrote it to max-age=14400, so a config correction took up to 4h to
    // reach browsers. Any Cache-Control here that permits storing it again
    // re-opens that window.
    assert.doesNotMatch(
        block,
        /add_header Cache-Control "(?!no-store")/,
        'only no-store may be sent for /config.js',
    );
});

test('gzip_static stays on everywhere else, so the bundle keeps its pre-built twins', () => {
    const template = readFileSync(TEMPLATE, 'utf8');
    const block = configLocation(template);
    const outside = template.replace(block, '');
    assert.match(outside, /^\s*gzip_static on;/m, 'the server block must still pre-compress the bundle');
    assert.doesNotMatch(
        outside,
        /gzip_static off;/,
        'only the runtime-config location may turn gzip_static off',
    );
});

test('config.js is in the precompressor base name list', () => {
    assert.ok(NO_TWIN.has('config.js'), 'NO_TWIN must contain the dist-root config.js');
});

test('no twin is written for config.js, but the rest of the bundle still gets one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'config-js-'));
    try {
        writeFileSync(join(dir, 'config.js'), CONFIG_JS);
        writeFileSync(join(dir, 'index.html'), `<html>${'a'.repeat(4096)}</html>`);
        const report = precompressDir(dir);

        assert.deepEqual(report.compressed, ['index.html']);
        assert.throws(
            () => readFileSync(join(dir, 'config.js.gz')),
            /ENOENT/,
            'a build-time twin would shadow the file the deployment overlays',
        );
        assert.ok(readFileSync(join(dir, 'index.html.gz')));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a bundle containing config.js passes the precompressed check without a twin', () => {
    const dir = mkdtempSync(join(tmpdir(), 'config-js-'));
    try {
        writeFileSync(join(dir, 'config.js'), CONFIG_JS);
        precompressDir(dir);
        const { checked, problems } = checkDir(dir);

        assert.deepEqual(problems, []);
        assert.equal(checked, 0, 'config.js must not be counted as needing a twin');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
