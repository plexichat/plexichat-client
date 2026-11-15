/**
 * The Add Friend modal lost its QR tabs in the Vite migration.
 *
 * templates/app.html carried the search / scan / my-QR tabs, and the module
 * (src/js/friends/qr.js) survived intact, so nothing failed: the JS looked up
 * elements that no longer existed and every call returned early. The tab
 * handler and the module's getElementById ids are now checked against the
 * markup, so deleting the markup again breaks a test instead of the feature.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP_HTML = readFileSync(join(ROOT, 'src/app.html'), 'utf8');
const QR_JS = readFileSync(join(ROOT, 'src/js/friends/qr.js'), 'utf8');

const idsIn = (source) =>
    new Set(
        [...source.matchAll(/getElementById\((['"])([a-zA-Z0-9_-]+)\1\)/g)].map(
            (match) => match[2],
        ),
    );

test('every element the QR module looks up exists in the app markup', () => {
    const ids = idsIn(QR_JS);
    // Pin the containers the feature cannot work without; the loop below covers
    // the rest, so a new lookup in the module is checked automatically.
    for (const required of [
        'qr-scanner-video',
        'qr-scanner-status',
        'qr-scanner-error',
        'start-qr-scanner',
        'stop-qr-scanner',
        'friend-qr-code',
        'qr-username',
    ]) {
        assert.ok(
            ids.has(required),
            `src/js/friends/qr.js should still look up #${required}`,
        );
    }
    for (const id of ids) {
        assert.match(
            APP_HTML,
            new RegExp(`id="${id}"`),
            `#${id} is looked up by src/js/friends/qr.js but missing from src/app.html`,
        );
    }
});

test('the add-friend modal offers search, scan and my-QR tabs again', () => {
    for (const tab of ['search', 'scan', 'qr']) {
        assert.match(
            APP_HTML,
            new RegExp(`data-tab="${tab}"`),
            `the modal needs the ${tab} tab: initFriendModalTabs() binds .friend-tab[data-tab]`,
        );
    }
    for (const panel of ['friend-search-tab', 'friend-scan-tab', 'friend-qr-tab']) {
        assert.match(
            APP_HTML,
            new RegExp(`id="${panel}"`),
            `the ${panel} panel must exist or its tab shows nothing`,
        );
    }
    // The tab strip is styled through .friend-modal-tabs in friends.css.
    assert.match(APP_HTML, /class="friend-modal-tabs"/);
    assert.match(
        readFileSync(join(ROOT, 'src/css/features/friends.css'), 'utf8'),
        /\.friend-modal-tabs\s*\{/,
    );
});

test('the scanner is bundled locally instead of pulled from a CDN', () => {
    assert.match(
        QR_JS,
        /^import jsQR from 'jsqr';$/m,
        'jsQR must be imported so Vite bundles it from node_modules',
    );
    assert.doesNotMatch(
        APP_HTML,
        /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/,
        'the client must not load third-party scripts at runtime',
    );
    assert.doesNotMatch(APP_HTML, /jsQR\.min\.js/);
});

test('the QR code encodes a link the deployment redirects to the app', () => {
    // generateFriendQRCode() builds <origin>/add-friend/<id>; the template must
    // answer that with a redirect into the app or the QR opens a 200 login page.
    const template = readFileSync(
        join(ROOT, 'docker/nginx/default.conf.template'),
        'utf8',
    );
    assert.match(QR_JS, /\/add-friend\/\$\{/);
    assert.match(
        template,
        /location ~ \^\/add-friend\/\(\[0-9\]\+\)\/\?\$ \{\s*return 302 \/app\.html\?add_friend=\$1;/,
    );
});
