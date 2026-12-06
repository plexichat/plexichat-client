// A11y: the pinned-messages list is the scroll viewport for a bounded
// (virtualized) row window. It must be reachable by keyboard and expose a
// role/name so assistive tech can identify the scroll region.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('pinned messages scroll container is keyboard focusable and named', async () => {
    const source = await readFile(
        new URL('../../src/js/modules/messages/message-actions.js', import.meta.url),
        'utf8',
    );
    const match = source.match(/<div class="pinned-messages-list" id="pinned-messages-list"[^>]*>/);
    assert.ok(match, 'the pinned-messages-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Pinned messages"/, 'scroll container must have an accessible name');
});

test('pinned messages list remains a real scroll viewport', async () => {
    const css = await readFile(
        new URL('../../src/css/features/voice.css', import.meta.url),
        'utf8',
    );
    assert.match(
        css,
        /\.pinned-messages-list\s*\{[^}]*overflow-y:\s*auto/,
        'the list must keep its own scroll viewport',
    );
});
