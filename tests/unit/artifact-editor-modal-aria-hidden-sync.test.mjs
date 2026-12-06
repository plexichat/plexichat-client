// WCAG 4.1.2 regression for the artifact editor dialog. The modal node is
// retained across openings (ensureModal() bails when it already exists).
// closeEditor() hid it and set aria-hidden="true"; openEditor() only removed
// the CSS `hidden` class, so the reopened dialog stayed aria-hidden and
// assistive tech could neither see nor announce its dialog semantics, title
// or status. Scalar, attribute-level assertions only -- no happy-dom DOM
// deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setEditorModalHidden } from '../../src/js/artifact-editor-modal-aria.js';

function mockModal() {
    const classes = new Set(['hidden']);
    const attrs = { 'aria-hidden': 'true', inert: '' };
    return {
        classes,
        attrs,
        classList: {
            add: (c) => classes.add(c),
            remove: (c) => classes.delete(c),
        },
        setAttribute: (n, v) => { attrs[n] = v; },
        removeAttribute: (n) => { delete attrs[n]; },
    };
}

test('showing the retained editor dialog clears aria-hidden and the hidden class', () => {
    const modal = mockModal();
    const written = setEditorModalHidden(modal, false);
    assert.equal(written, null, 'show path reports aria-hidden removed');
    assert.equal(modal.classes.has('hidden'), false, 'CSS hidden class removed');
    assert.equal(Object.hasOwn(modal.attrs, 'aria-hidden'), false, 'aria-hidden removed on show');
    assert.equal(Object.hasOwn(modal.attrs, 'inert'), false,
        'inert lifted on show so the dialog controls are tabbable again');
});

test('hiding the editor dialog re-stamps aria-hidden=true and restores hidden class', () => {
    const modal = mockModal();
    setEditorModalHidden(modal, false);
    const written = setEditorModalHidden(modal, true);
    assert.equal(written, 'true', 'hide path reports aria-hidden=true');
    assert.equal(modal.classes.has('hidden'), true, 'CSS hidden class restored');
    assert.equal(modal.attrs['aria-hidden'], 'true', 'aria-hidden restored on hide');
    assert.equal(modal.attrs['inert'], '', 'hidden subtree is inert so its controls leave the tab order');
});

test('artifact editor open and close paths both route through the sync helper', () => {
    const src = readFileSync(
      new URL('../../src/js/artifact-editor.js', import.meta.url),
      'utf8',
    );
    assert.match(
      src,
      /import \{ setEditorModalHidden \} from "\.\/artifact-editor-modal-aria\.js";/,
      'helper is imported',
    );
    assert.equal(
      (src.match(/setEditorModalHidden\(modal, false\)/g) || []).length,
      1,
      'open path calls helper exactly once with false',
    );
    assert.equal(
      (src.match(/setEditorModalHidden\(modal, true\)/g) || []).length,
      1,
      'close path calls helper exactly once with true',
    );
    assert.doesNotMatch(
      src,
      /modal\.setAttribute\("aria-hidden", "true"\)/,
      'close no longer writes aria-hidden directly',
    );
});


test('a hidden retained dialog with focusable children is inert; reveal restores tabbability', () => {
    const modal = mockModal();
    // The editor dialog keeps its controls mounted across openings: buttons,
    // a select and a focusable region. Hiding must not leave them tabbable
    // behind aria-hidden; an inert subtree is the guard, with a plain stub.
    const controls = [
        { tag: 'button', attrs: {} },
        { tag: 'select', attrs: {} },
        { tag: 'div', attrs: { tabindex: '0' } },
    ];
    modal.children = controls;

    setEditorModalHidden(modal, true);
    assert.equal(modal.attrs['aria-hidden'], 'true', 'subtree stays aria-hidden while hidden');
    assert.equal(Object.hasOwn(modal.attrs, 'inert'), true, 'the whole subtree is inert');
    assert.equal(controls.length, 3, 'focusable controls remain mounted, not removed');

    setEditorModalHidden(modal, false);
    assert.equal(Object.hasOwn(modal.attrs, 'inert'), false, 'inert removed on reveal');
    assert.equal(Object.hasOwn(modal.attrs, 'aria-hidden'), false, 'aria-hidden removed on reveal');
});
