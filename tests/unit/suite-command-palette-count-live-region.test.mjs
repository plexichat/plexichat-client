// Regression: the suite command palette's result-count label is a dynamic
// status message ("N commands" / "No matching commands"). It must be a polite
// live region so screen-reader users learn that a query matched nothing.
// Assertions stay scalar/attribute-only — no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { createCommandPalette } from '../../src/js/suite/shared/command-palette.js';

function setup() {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.HTMLElement = window.HTMLElement;
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const palette = createCommandPalette({
        root,
        commands: [
            { id: 'a', label: 'Alpha action', group: 'Tools' },
        ],
        doc: window.document,
    });
    return { window, root, palette, count: root.querySelector('.suite-palette-count') };
}

test('suite palette count is a polite status live region', () => {
    const { palette, count, root } = setup();
    try {
        assert.ok(count, 'count node exists');
        assert.equal(count.getAttribute('role'), 'status');
        assert.equal(count.getAttribute('aria-live'), 'polite');
        assert.equal(count.getAttribute('aria-atomic'), 'true');
    } finally {
        palette.destroy();
        root.remove();
    }
});

test('no-results message updates the live region without losing semantics', () => {
    const { window, palette, count, root } = setup();
    try {
        palette.open();
        const input = root.querySelector('.suite-palette-input');
        input.value = 'zzz-no-such-command';
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        assert.equal(String(count.textContent), 'No matching commands');
        assert.equal(count.getAttribute('role'), 'status');
        assert.equal(count.getAttribute('aria-live'), 'polite');

        input.value = 'alpha';
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        assert.equal(String(count.textContent), '1 command');
        assert.equal(count.getAttribute('role'), 'status');
        assert.equal(count.getAttribute('aria-live'), 'polite');
    } finally {
        palette.destroy();
        root.remove();
    }
});
