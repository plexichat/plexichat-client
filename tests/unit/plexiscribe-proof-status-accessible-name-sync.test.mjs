// A11Y regression: PlexiScribe's docked proofing panel kept one retained
// ".plexiscribe-proof-status" node for the "N of M occurrences · K distinct"
// counter and rewrote only its textContent as the user stepped through issues
// or applied fixes. A bare div has no status role, accessible name or live
// region, so assistive tech never learnt the counter or its changes. The node
// now carries role=status + aria-live=polite, and updateStatus() writes the
// aria-label from the same message it paints, on every update path.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const SOURCE = readFileSync(
    new URL('../../src/js/plexiscribe/proofing-panel.js', import.meta.url),
    'utf8',
);

test('proofing status is wired with named polite semantics at creation and update', () => {
    assert.match(SOURCE, /status\.setAttribute\('role', 'status'\)/);
    assert.match(SOURCE, /status\.setAttribute\('aria-live', 'polite'\)/);
    assert.match(SOURCE, /status\.setAttribute\('aria-label', message\)/);
    assert.match(SOURCE, /status\.textContent = message;/);
});

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.NodeFilter = win.NodeFilter;

const { openProofingPanel, closeProofingPanel } = await import(
    '../../src/js/plexiscribe/proofing-panel.js?proof-status-a11y'
);

function openPanel() {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<p>teh teh teh</p>';
    document.body.appendChild(editor);
    return { editor, panel: openProofingPanel(editor) };
}

test('retained occurrence counter keeps a synced accessible name on every update', () => {
    const { panel } = openPanel();
    const status = panel.querySelector('.plexiscribe-proof-status');
    assert.ok(status, 'status counter is present');
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.textContent, status.getAttribute('aria-label'));
    assert.match(status.getAttribute('aria-label'), /^1 of 3 occurrences · 1 distinct$/);

    const next = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Next');
    assert.ok(next, 'Next control exists');
    next.click();

    const after = panel.querySelector('.plexiscribe-proof-status');
    assert.equal(after === status, true, 'the counter node is retained, not rebuilt');
    assert.equal(after.textContent, after.getAttribute('aria-label'), 'name synced after Next');
    assert.match(after.getAttribute('aria-label'), /^2 of 3 occurrences · 1 distinct$/);

    const prev = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Previous');
    assert.ok(prev, 'Previous control exists');
    prev.click();
    assert.equal(status.textContent, status.getAttribute('aria-label'), 'name synced after Previous');
    assert.match(status.getAttribute('aria-label'), /^1 of 3 occurrences · 1 distinct$/);

    closeProofingPanel();
});
