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

test('the example config and the container template agree on /suite', () => {
    // The example is the non-container reference deployment. It had the route
    // while the image did not, which is how /suite shipped broken.
    const example = readFileSync(join(ROOT, 'nginx.conf.example'), 'utf8');
    assert.match(example, /location ~ \^\/suite\(\/\.\*\)\?\$ \{\s*try_files \/suite\.html =404;/);
    assert.match(TEMPLATE, /location = \/suite \{\s*try_files \/suite\.html =404;/);
});
