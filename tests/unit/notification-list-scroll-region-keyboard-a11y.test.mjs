// A11y: #notification-list is the notification-bell dropdown's height-bounded
// scroll viewport (max-height: 320px; overflow-y: auto). A scrollable region
// must be reachable by keyboard and expose a role/name so assistive tech can
// identify it. Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('notification list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(
        new URL('../../src/app.html', import.meta.url),
        'utf8',
    );
    const match = source.match(/<div\b[^>]*\bid="notification-list"[^>]*>/s);
    assert.ok(match, 'the #notification-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Notifications"/, 'scroll container must have an accessible name');
});

test('notification list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(
        new URL('../../src/css/layout/header.css', import.meta.url),
        'utf8',
    );
    assert.match(
        css,
        /\.notification-list\s*\{[^}]*max-height:\s*320px[^}]*overflow-y:\s*auto/,
        'the list must keep its own height-bounded scroll viewport',
    );
});
