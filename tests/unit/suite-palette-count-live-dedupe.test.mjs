// A11Y regression (WCAG 4.1.3 Status Messages): the suite command palette's
// result-count node is a persistent polite aria-live region. render() runs on
// every keystroke and used to rewrite the count string unconditionally, so a
// longer query that kept the same number of matches re-announced identical
// text on every keystroke. The count is now written only when its text changes.
// Assertions stay scalar/attribute-only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { createCommandPalette } from '../../src/js/suite/shared/command-palette.js';

function setup(commands) {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.HTMLElement = window.HTMLElement;
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const palette = createCommandPalette({ root, commands, doc: window.document });
    const count = root.querySelector('.suite-palette-count');

    // Count writes to the live region so identical repaints are observable.
    let proto = count;
    let descriptor = null;
    while (proto && !descriptor) {
        descriptor = Object.getOwnPropertyDescriptor(proto, 'textContent');
        proto = Object.getPrototypeOf(proto);
    }
    let writes = 0;
    Object.defineProperty(count, 'textContent', {
        configurable: true,
        get() { return descriptor.get.call(this); },
        set(value) { writes += 1; descriptor.set.call(this, value); },
    });

    return { window, root, palette, count, writes: () => writes };
}

function type(input, window, value) {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('suite palette count is not re-announced on keystrokes that keep the same match count', () => {
    const { window, root, palette, count, writes } = setup([
        { id: 'a', label: 'Alpha', group: 'Tools' },
        { id: 'b', label: 'Alpine', group: 'Tools' },
    ]);
    try {
        palette.open();
        const input = root.querySelector('.suite-palette-input');
        assert.equal(count.getAttribute('role'), 'status');
        assert.equal(count.getAttribute('aria-live'), 'polite');
        assert.equal(count.getAttribute('aria-atomic'), 'true');

        // "al" and "alp" both match the same two commands -> "2 commands".
        type(input, window, 'al');
        assert.equal(String(count.textContent), '2 commands');
        const afterFirst = writes();
        type(input, window, 'alp');
        assert.equal(String(count.textContent), '2 commands');
        assert.equal(writes(), afterFirst, 'identical count must not rewrite the polite live region');

        // No-match text is identical across keystrokes and must not re-announce.
        type(input, window, 'zzz');
        assert.equal(String(count.textContent), 'No matching commands');
        const afterNoMatch = writes();
        type(input, window, 'zzzz');
        assert.equal(String(count.textContent), 'No matching commands');
        assert.equal(writes(), afterNoMatch, 'identical no-results text must not re-announce');

        // A genuinely different message still updates the region.
        type(input, window, '');
        assert.equal(String(count.textContent), '2 commands');
        assert.equal(writes(), afterNoMatch + 1);
    } finally {
        palette.destroy();
        root.remove();
    }
});
