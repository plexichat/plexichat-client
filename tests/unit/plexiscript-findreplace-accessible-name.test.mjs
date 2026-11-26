// PlexiScript's find bar renders its Find / Replace fields with only a
// placeholder. A placeholder is a hint, not an accessible name: it vanishes
// as soon as the user types, leaving the field unlabelled for screen readers.
// The sibling PlexiScribe find bar already gives both fields an aria-label;
// this test locks in the same guarantee for PlexiScript.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.NodeFilter = window.NodeFilter;

const { createFindReplace } = await import('../../src/js/plexiscript/findreplace.js');

const MODAL_ID = 'ps-fr-a11y-modal';

/** Names that survive the placeholder clearing. Placeholder is deliberately ignored. */
function programmaticName(input) {
    const ariaLabel = (input.getAttribute('aria-label') || '').trim();
    if (ariaLabel) return ariaLabel;
    const labelledBy = (input.getAttribute('aria-labelledby') || '').trim();
    if (labelledBy) return labelledBy;
    if (input.labels && input.labels.length) return 'label element';
    const title = (input.getAttribute('title') || '').trim();
    if (title) return title;
    return '';
}

function renderFindBar() {
    document.body.innerHTML = '';
    const wrap = document.createElement('div');
    const editor = document.createElement('div');
    editor.className = 'plexiscript-editor';
    wrap.appendChild(editor);
    document.body.appendChild(wrap);

    const state = { editor: { dom: editor }, filename: 'script.py', language: 'python' };
    const api = createFindReplace({
        MODAL_ID,
        state,
        $: (id) => document.getElementById(id),
        updateCursorPosition() {},
        onLocalContentChange() {},
    });
    api.openFindReplace(true);
    return document.getElementById(`${MODAL_ID}-findbar`);
}

test('PlexiScript find bar fields keep an accessible name after the placeholder clears', () => {
    const bar = renderFindBar();
    assert.ok(bar, 'find bar rendered');

    for (const id of [`${MODAL_ID}-find-input`, `${MODAL_ID}-replace-input`]) {
        const input = bar.querySelector(`#${id}`);
        assert.ok(input, `${id} rendered`);
        assert.equal(input.tagName.toLowerCase(), 'input');

        // Baseline: the field relies on a placeholder (which is NOT a name).
        assert.ok(input.getAttribute('placeholder'), `${id} has a placeholder hint`);

        // Clear the placeholder to prove the name does not depend on it.
        input.removeAttribute('placeholder');
        assert.ok(
            programmaticName(input),
            `${id} must have an aria-label / aria-labelledby / <label> / title independent of placeholder`,
        );
    }
});
