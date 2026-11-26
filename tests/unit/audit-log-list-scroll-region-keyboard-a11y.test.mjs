// A11y: #audit-log-list in the server-settings modal is the height-bounded
// scroll viewport (max-height: 500px; overflow-y: auto) for the server audit
// log. A scrollable region must be reachable by keyboard and expose a
// role/name so assistive tech can identify it. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const UI_PATH = new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url);

test('server audit-log list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(UI_PATH, 'utf8');
    const match = source.match(/<div class="audit-log-list" id="audit-log-list"[^>]*>/);
    assert.ok(match, 'the #audit-log-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Audit log"/, 'scroll container must have an accessible name');
});

test('server audit-log list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(
        new URL('../../src/css/features/servers.css', import.meta.url),
        'utf8',
    );
    assert.match(
        css,
        /\.audit-log-list\s*\{[^}]*max-height:\s*500px[^}]*overflow-y:\s*auto/,
        'the audit-log list must keep its own height-bounded scroll viewport',
    );
});
