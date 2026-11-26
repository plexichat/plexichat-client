/**
 * The client image's CSP must be able to allow a cross-origin API.
 *
 * The deployed SPA is served from app.<domain> with `config.js` pointing
 * `serverUrl` at api.<domain>. If the nginx CSP keeps a hard-coded
 * `connect-src 'self'`, the browser blocks /capabilities and /auth/register
 * before a single byte reaches the API (a real sign-up outage: the console
 * reports a connect-src violation and registration silently fails).
 *
 * Fix: docker/nginx/default.conf.template substitutes ${PLEXICHAT_CONNECT_SRC}
 * at container start, defaulting to `'self'` but overridable per deployment.
 * These tests pin the wiring and the rendered result so a future edit cannot
 * quietly bake the restrictive value back in.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = join(ROOT, 'docker/nginx/default.conf.template');
const DOCKERFILE = join(ROOT, 'Dockerfile');

const read = (path) => readFileSync(path, 'utf8');

function render(envValue) {
    const result = spawnSync(
        'envsubst',
        ['${PLEXICHAT_CONNECT_SRC}'],
        { input: read(TEMPLATE), encoding: 'utf8', env: { PLEXICHAT_CONNECT_SRC: envValue } },
    );
    if (result.error && result.error.code === 'ENOENT') return null;
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
}

test('every CSP in the nginx config takes connect-src from the environment', () => {
    const template = read(TEMPLATE);
    const cspHeaders = template.match(/add_header Content-Security-Policy/g) || [];
    assert.ok(cspHeaders.length >= 4, 'expected the server and per-location CSP headers');
    const withPlaceholder = template.match(/connect-src \$\{PLEXICHAT_CONNECT_SRC\};/g) || [];
    assert.equal(
        withPlaceholder.length,
        cspHeaders.length,
        'each CSP header must use ${PLEXICHAT_CONNECT_SRC} (nginx drops inherited add_header in locations that set their own)',
    );
    assert.doesNotMatch(
        template,
        /connect-src 'self';/,
        'a hard-coded connect-src \'self\' would re-break cross-origin API deployments',
    );
});

test('the image renders the template at start-up with a same-origin default', () => {
    const dockerfile = read(DOCKERFILE);
    assert.match(
        dockerfile,
        /COPY docker\/nginx\/default\.conf\.template \/etc\/nginx\/templates\//,
        'the template must land in the entrypoint-processed template dir',
    );
    assert.doesNotMatch(
        dockerfile,
        /default\.conf \/etc\/nginx\/conf\.d\/default\.conf/,
        'copying straight to conf.d would bypass the entrypoint and bake the CSP',
    );
    assert.match(
        dockerfile,
        /ENV PLEXICHAT_CONNECT_SRC="'self'"/,
        'the default must stay same-origin when the operator sets nothing',
    );
});

test('rendering keeps the default and widens for a configured API origin', (t) => {
    const fallback = render("'self'");
    const widened = render("'self' https://api.plexichat.com wss://api.plexichat.com");
    if (fallback === null) {
        t.skip('envsubst is not installed on this machine');
        return;
    }
    assert.match(fallback, /connect-src 'self';/);
    assert.match(
        widened,
        /connect-src 'self' https:\/\/api\.plexichat\.com wss:\/\/api\.plexichat\.com;/,
    );
    // Only the named variable may be substituted: nginx's own $host/$uri
    // variables must survive rendering or every proxy/redirect breaks.
    for (const rendered of [fallback, widened]) {
        assert.match(rendered, /\$host/);
        assert.match(rendered, /\$uri/);
        assert.doesNotMatch(rendered, /\$\{PLEXICHAT_CONNECT_SRC\}/);
    }
});
