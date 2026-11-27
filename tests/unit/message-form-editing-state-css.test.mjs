/**
 * Scalar CSS guard for the live composer editing state.
 *
 * messages.js:startEditMessage() adds the `editing` state class to
 * #message-form, but the committed tree had no CSS rule matching that state;
 * its accent rail was keyed to `.message-input-container.editing-mode`, a
 * class no JS in the tree ever emits. This test reads the stylesheet and the
 * emitter as plain text -- scalar/string assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../src/css/layout/main-content.css', import.meta.url));
const JS = fileURLToPath(new URL('../../src/js/messages.js', import.meta.url));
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

test('composer JS emits the editing state on the message form (non-vacuity)', () => {
    assert.match(js, /classList\.add\(["']editing["']\)/);
    assert.match(js, /getElementById\(["']message-form["']\)/);
    // The legacy selector is dead: no JS applies it.
    assert.doesNotMatch(js, /editing-mode/);
});

test('legacy editing-mode rail has no emitter (why the scoped rule is needed)', () => {
    assert.match(css, /\.message-input-container\.editing-mode\s*\{/);
});

test('live #message-form.editing state has a rule of its own', () => {
    const block = blockFor('#message-form.editing');
    assert.ok(block.trim().length > 0, 'editing rule is empty');
});

test('editing state gets a token-backed accent rail', () => {
    const block = blockFor('#message-form.editing');
    assert.match(block, /box-shadow:\s*inset\s+0\s+2px\s+0/);
    assert.match(block, /var\(--accent-rgb\)/);
});

test('editing rule uses only theme tokens (no bare colours)', () => {
    const block = blockFor('#message-form.editing');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(block, /\brgba?\(\s*\d/);
});

test('referenced accent token is defined in the design system', () => {
    const vars = fs.readFileSync(
        fileURLToPath(new URL('../../src/css/base/variables.css', import.meta.url)),
        'utf8',
    );
    assert.match(vars, /--accent-rgb\s*:/);
});
