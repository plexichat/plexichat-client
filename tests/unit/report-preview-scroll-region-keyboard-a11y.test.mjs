// A11y: the Report Message dialog quotes the reported message inside
// `.report-preview-content`, a height-bounded overflow-y:auto scroll viewport
// (max-height:100px) emitted by message-actions.js. The container held only
// static text with no focusable descendants, so keyboard users could not
// focus and scroll it to read off-screen quote text, and assistive tech had
// no named region for the viewport. Scalar/source attribute assertions only;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/modules/messages/message-actions.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/components/modals-deferred.css', import.meta.url);

test('report-preview quote scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/<div class="report-preview-content"[^>]*>/);
    assert.ok(match, 'the .report-preview-content scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Reported message preview"/, 'scroll container must have an accessible name');
});

test('report-preview quote remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.report-preview-content\s*\{[^}]*max-height:\s*100px/,
        'the quote must keep its 100px height cap',
    );
    assert.match(
        css,
        /\.report-preview-content\s*\{[^}]*overflow-y:\s*auto/,
        'the quote must keep its overflow-y:auto scroll viewport',
    );
});
