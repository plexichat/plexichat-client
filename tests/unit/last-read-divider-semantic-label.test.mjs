/**
 * Regression: the "— New —" last-read divider between read and unread messages
 * was rendered as a bare decorative <div>: no role and no accessible name, so
 * the read/unread boundary was invisible to assistive tech. Every render path
 * now gives it role="separator" and aria-label="New messages". Plain-text /
 * scalar assertions only -- no DOM, no happy-dom, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const renderer = read('../../src/js/modules/messages/message-renderer.js');
const ui = read('../../src/js/modules/messages/message-ui.js');
const virtual = read('../../src/js/modules/messages/message-virtual-list.js');

function assertDomDivider(src, name) {
    assert.match(src, /setAttribute\(["']role["'],\s*["']separator["']\)/,
        `${name}: created divider gets the separator role`);
    assert.match(src, /setAttribute\(["']aria-label["'],\s*["']New messages["']\)/,
        `${name}: created divider gets a spoken label`);
}

test('DOM render paths give the unread divider a semantic role and label', () => {
    assertDomDivider(renderer, 'message-renderer.js');
    assertDomDivider(ui, 'message-ui.js');
    assertDomDivider(virtual, 'message-virtual-list.js');
});

test('HTML-string render paths give the unread divider a semantic role and label', () => {
    const markup = /class="last-read-divider" role="separator" aria-label="New messages"/;
    assert.match(renderer, markup, 'message-renderer.js divider markup is labelled');
    assert.match(ui, markup, 'message-ui.js divider markup is labelled');
});

test('no render path emits a bare decorative divider line', () => {
    const bare = /class=["']last-read-divider["']\s*>\s*<span class="last-read-label">/;
    for (const [name, src] of Object.entries({ renderer, ui, virtual })) {
        assert.equal(bare.test(src), false, `${name}: no unlabelled divider markup`);
    }
});
