// Regression: the docked PlexiScribe proofing panel is opened by clicking the
// ribbon "Spell Check" button. The panel is appended to the editor's parent,
// far from that trigger in DOM order, so focus stayed on the ribbon button and
// keyboard users could neither reach the panel's controls nor dismiss it
// without a long Tab tour. openProofingPanel now focuses the panel's first
// control on open. Scalar/attribute assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.NodeFilter = win.NodeFilter;

const proofing = await import('../../src/js/plexiscribe/proofing-panel.js');

function fixture() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<p>teh teh</p>';
    container.appendChild(editor);
    document.body.appendChild(container);
    const trigger = document.createElement('button');
    trigger.textContent = 'Spell Check';
    document.body.appendChild(trigger);
    trigger.focus();
    return { editor, trigger };
}

test('click-opened proofing panel moves focus off the trigger into the panel', () => {
    const { editor, trigger } = fixture();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');

    const panel = proofing.openProofingPanel(editor);
    assert.ok(panel, 'proofing panel rendered');
    assert.equal(document.activeElement === trigger, false, 'focus left the ribbon trigger');
    assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
    proofing.closeProofingPanel();
});

test('opening focuses the panel first control so it can be navigated and dismissed', () => {
    const { editor } = fixture();
    const panel = proofing.openProofingPanel(editor);
    const first = panel.querySelector('button');
    assert.ok(first, 'panel exposes a first button control');
    assert.equal(document.activeElement === first, true, 'focus landed on the first panel control');
    proofing.closeProofingPanel();
});
