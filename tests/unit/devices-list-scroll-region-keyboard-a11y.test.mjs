// A11y: #devices-list on the Security > Sessions settings page is the
// height-bounded scroll viewport (max-height: 60vh; overflow-y: auto) for the
// windowed "Known Devices" list. Off-screen rows are reachable only by
// scrolling, so the container must be keyboard-focusable and expose a
// role/name so assistive tech can identify it. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML_PATH = new URL('../../src/settings.html', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/settings.css', import.meta.url);

test('devices list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(HTML_PATH, 'utf8');
    const match = source.match(/<div\b[^>]*\bid="devices-list"[^>]*>/s);
    assert.ok(match, 'the #devices-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Known devices"/, 'scroll container must have an accessible name');
});

test('devices list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /#devices-list\.sessions-list\s*\{[^}]*max-height:\s*60vh[^}]*overflow-y:\s*auto/,
        'the devices list must keep its own height-bounded scroll viewport',
    );
});
