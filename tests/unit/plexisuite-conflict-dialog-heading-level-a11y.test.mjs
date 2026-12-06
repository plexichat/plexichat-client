// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSuite "Move conflict"
// alertdialog titled itself with an <h4>, while every sibling in-app dialog
// title (Add Passkey, server settings, PlexiSum prompts, PlexiStash dialogs)
// is an <h2>. A level-4 title skipped level 3 in the screen-reader outline.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/launcher/drag-drop.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

function conflictDialogMarkup() {
    const s = src();
    const start = s.indexOf("dialog.className = 'plexisuite-conflict-dialog'");
    assert.ok(start >= 0, 'Move conflict dialog builder must exist');
    const end = s.indexOf('const message =', start);
    assert.ok(end > start, 'conflict dialog heading block must be bounded');
    return s.slice(start, end);
}

test('Move conflict alertdialog keeps labelled dialog semantics', () => {
    const s = src();
    assert.ok(s.includes("dialog.setAttribute('role', 'alertdialog');"), 'alertdialog role preserved');
    assert.ok(s.includes("dialog.setAttribute('aria-modal', 'true');"), 'modal semantics preserved');
    assert.ok(s.includes("dialog.setAttribute('aria-labelledby', 'plexisuite-conflict-title');"),
        'dialog remains labelled by its visible title');
});

test('Move conflict title is an h2, not a level-skipping h4', () => {
    const markup = conflictDialogMarkup();
    assert.match(markup, /document\.createElement\('h2'\)/, 'visible title uses a level-2 heading');
    assert.match(markup, /title\.id = 'plexisuite-conflict-title'/, 'title id preserved');
    assert.match(markup, /title\.textContent = 'Move conflict'/, 'visible title text preserved');
    assert.doesNotMatch(markup, /createElement\('h4'\)/, 'no h4 title may remain');
});
