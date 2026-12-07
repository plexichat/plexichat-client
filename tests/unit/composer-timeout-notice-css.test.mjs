/**
 * Scalar CSS guard for the timed-out composer notice.
 *
 * updateMessageInputStatus() emits `.timed-out` on #message-input-container
 * and a bare `<div class="timeout-notice">` before the input. Both classes had
 * no CSS rule anywhere in the committed tree; because the container is a flex
 * row, the notice rendered as an unstyled inline item beside the disabled
 * input. This test reads the stylesheet and the emitter as plain text —
 * scalar/string assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../src/css/layout/main-content.css', import.meta.url));
const JS = fileURLToPath(new URL('../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url));
const css = fs.readFileSync(CSS, 'utf8');
const js = fs.readFileSync(JS, 'utf8');

function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('composer emits the timed-out state and notice classes', () => {
    assert.match(js, /classList\.add\(['"]timed-out['"]\)/);
    assert.match(js, /className\s*=\s*['"]timeout-notice['"]/);
});

test('timed-out composer container has a themed warning rail', () => {
    const block = blockFor('.message-input-container.timed-out');
    assert.match(block, /box-shadow:\s*inset\s+0\s+2px\s+0/);
    assert.match(block, /var\(--warning\)/);
});

test('timeout notice is a full-width themed banner above the input', () => {
    const block = blockFor('.message-input-container.timed-out .timeout-notice');
    assert.match(block, /flex:\s*1\s+1\s+100%/);
    assert.match(block, /order:\s*-1/);
    assert.match(block, /width:\s*100%/);
    assert.match(block, /var\(--bg-secondary\)/);
    assert.match(block, /var\(--text-primary\)/);
    assert.match(block, /var\(--space-2\)/);
    assert.match(block, /color-mix\([^;]*var\(--warning\)/);
});
