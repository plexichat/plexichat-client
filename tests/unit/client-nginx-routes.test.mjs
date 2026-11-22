/**
 * Every logical route needs its own nginx location, not the SPA fallback.
 *
 * `src/suite.html` was a vite input and made it into the image, but the image's
 * config only routed `/app` and `/settings`: `/suite` fell through to
 * `location / { try_files $uri $uri/ /index.html; }` and was answered with
 * index.html -- the login SPA -- which redirected to /app.html. PlexiSuite was
 * unreachable while the server returned 200. `nginx.conf.example` (the
 * non-container deployment) had the route, so the only deployment missing it
 * was the one users actually hit.
 *
 * These tests fail if a route loses its location, if a location stops pointing
 * at its own entry file, or if the entry file disappears from the build.
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = readFileSync(
    join(ROOT, 'docker/nginx/default.conf.template'),
    'utf8',
);

const ROUTES = [
    { path: '/app', entry: 'app.html' },
    { path: '/suite', entry: 'suite.html' },
    { path: '/settings', entry: 'settings.html' },
    { path: '/register', entry: 'register.html' },
    { path: '/forgot-password', entry: 'forgot-password.html' },
    { path: '/reset-password', entry: 'reset-password.html' },
    { path: '/oauth-callback', entry: 'oauth-callback.html' },
];

const escape = (value) => value.replace(/[/^~]/g, (match) => `\\${match}`);

for (const { path, entry } of ROUTES) {
    test(`${path} is served from ${entry}, not the SPA fallback`, () => {
        const exact = new RegExp(
            `location = ${escape(path)} \\{\\s*try_files /${entry} =404;`,
        );
        const prefixed = new RegExp(
            `location \\^~ ${escape(path)}/ \\{\\s*try_files /${entry} =404;`,
        );
        assert.match(TEMPLATE, exact, `${path} must map to /${entry}`);
        assert.match(TEMPLATE, prefixed, `${path}/... must map to /${entry}`);
        assert.ok(
            existsSync(join(ROOT, 'src', entry)),
            `${entry} must exist as a build input`,
        );
    });
}

test('every HTML route the example serves has a location in the template', () => {
    // The template drifted from the example once already: /suite, and then the
    // register and password-reset pages, existed in the example and not in the
    // image. Reading the example's own routes makes that drift a test failure
    // instead of a 200 that renders the wrong page.
    const example = readFileSync(join(ROOT, 'nginx.conf.example'), 'utf8');
    // Read the example a block at a time instead of with one expression: the
    // header and the try_files line are separate lines, and matching them as a
    // unit would silently stop finding routes the moment either is reflowed.
    const served = [];
    const lines = example.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
        const header = lines[index].match(/location ~ \^\/([a-z-]+)/);
        if (!header) continue;
        const block = lines.slice(index, index + 4).join(' ');
        const body = block.match(/try_files \/([a-z-]+)\.html =404;/);
        if (body) served.push({ route: `/${header[1]}`, entry: `${body[1]}.html` });
    }
    assert.ok(
        served.length >= ROUTES.length,
        `the example must declare at least the routes this test pins (found ${served.length})`,
    );
    for (const { route, entry } of served) {
        assert.match(
            TEMPLATE,
            new RegExp(`location = ${escape(route)} \\{\\s*try_files /${escape(entry)} =404;`),
            `${route} from the example must exist in the container template`,
        );
    }
});

test('invite links and friend QR links redirect into the app', () => {
    // These two are redirects rather than entry files: the app reads the code or
    // the user id out of the query string. Without the locations the request
    // falls to `location /` and is answered with index.html -- a 200 that opens
    // the login page and drops the invite.
    assert.match(
        TEMPLATE,
        /location ~ \^\/invite\/\(\.\+\)\$ \{\s*return 302 \/app\.html\?invite=\$1;/,
    );
    assert.match(
        TEMPLATE,
        /location ~ \^\/add-friend\/\(\[0-9\]\+\)\/\?\$ \{\s*return 302 \/app\.html\?add_friend=\$1;/,
    );
    // The example is the reference deployment; it must not drift from the image.
    const example = readFileSync(join(ROOT, 'nginx.conf.example'), 'utf8');
    assert.match(example, /\/app\.html\?invite=\$1/);
    assert.match(example, /\/app\.html\?add_friend=\$1/);
});

test('the example config and the container template agree on /suite', () => {
    // The example is the non-container reference deployment. It had the route
    // while the image did not, which is how /suite shipped broken.
    const example = readFileSync(join(ROOT, 'nginx.conf.example'), 'utf8');
    assert.match(example, /location ~ \^\/suite\(\/\.\*\)\?\$ \{\s*try_files \/suite\.html =404;/);
    assert.match(TEMPLATE, /location = \/suite \{\s*try_files \/suite\.html =404;/);
});
