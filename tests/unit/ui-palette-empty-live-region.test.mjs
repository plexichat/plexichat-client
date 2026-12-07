// A no-match query in the shared (recency-ranked) UI command palette must be
// announced through a persistent polite live status region, not merely toggled
// as a hidden div. The dialog-backed palette, suite palette, Quick Open and the
// composer slash popup all expose their "no results" feedback as a live region;
// this palette was the odd one out, leaving screen-reader users with no cue
// that a typed query matched nothing.
//
// Scalar attribute/boolean assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { createCommandPalette } = await import('../../src/js/ui/palette-core.js');

const COMMANDS = [
    { id: 'save', label: 'Save', group: 'File' },
    { id: 'view', label: 'View', group: 'View' },
];

function makePalette() {
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const palette = createCommandPalette({
        root,
        doc: window.document,
        commands: COMMANDS,
        onRun: () => {},
    });
    palette.open();
    return {
        root,
        palette,
        input: root.querySelector('.pcx-palette-input'),
        empty: root.querySelector('.pcx-palette-empty'),
    };
}

function type(input, value) {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('the shared palette empty state is a persistent polite live status', () => {
    const { root, palette, empty } = makePalette();
    try {
        assert.ok(empty, 'empty state node exists');
        assert.equal(empty.getAttribute('role'), 'status',
            'the no-match message must be a status region');
        assert.equal(empty.getAttribute('aria-live'), 'polite',
            'the no-match message must be announced politely');
        assert.equal(empty.getAttribute('aria-atomic'), 'true',
            'the message must be read as a whole');
        assert.equal(root.querySelector('.pcx-palette-empty') === empty, true,
            'one persistent live region, not a node rebuilt per render');
    } finally {
        palette.destroy();
    }
});

test('a no-match query is announced and a matching query clears it', () => {
    const { root, palette, input, empty } = makePalette();
    try {
        type(input, 'zzz-no-such-command');
        assert.equal(root.querySelectorAll('.pcx-palette-item').length, 0,
            'no phantom option for an unmatched query');
        assert.equal(empty.hidden, false, 'empty state is shown');
        assert.equal(String(empty.textContent).includes('No matching commands'), true,
            'the empty state carries an explanatory message');

        type(input, 'save');
        assert.equal(empty.hidden, true, 'a matching query hides the empty state');
        assert.equal(root.querySelectorAll('.pcx-palette-item').length, 1,
            'the matching option renders');
        assert.equal(String(empty.textContent), '',
            'stale "no results" text is not left in the live region');
    } finally {
        palette.destroy();
    }
});
