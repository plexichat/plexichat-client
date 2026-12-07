// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash "Compare
// versions" dialog declares role="dialog" + aria-modal="true" but its visible
// title was a plain <strong> with no heading semantics, and the dialog's
// accessible name came from a detached aria-label. Give the visible title a
// stable id + role=heading (level 2) and name the dialog from it via
// aria-labelledby. Scalar source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url);
const SRC = readFileSync(SRC_URL, 'utf8');

function showVersionCompareBody() {
    const start = SRC.indexOf('function showVersionCompare(');
    assert.ok(start >= 0, 'workspace.js must define showVersionCompare');
    const ends = [
        SRC.indexOf('\n    function ', start + 1),
        SRC.indexOf('\n    async function ', start + 1),
    ].filter((i) => i >= 0);
    return SRC.slice(start, ends.length ? Math.min(...ends) : SRC.length);
}

test('compare-versions dialog is named from its visible heading id', () => {
    const body = showVersionCompareBody();
    assert.ok(body.includes("panel.setAttribute('role', 'dialog')"), 'dialog role kept');
    assert.ok(body.includes("panel.setAttribute('aria-modal', 'true')"), 'aria-modal kept');
    assert.ok(body.includes("panel.setAttribute('aria-labelledby', compareTitleId)"),
        'dialog must be named via aria-labelledby pointing at its visible heading');
    assert.equal(body.includes("panel.setAttribute('aria-label', 'Compare versions')"), false,
        'the detached aria-label must be removed');
});

test('compare-versions title is a real level-2 heading with a stable per-dialog id', () => {
    const body = showVersionCompareBody();
    assert.ok(body.includes('<strong id="${compareTitleId}" role="heading" aria-level="2">Compare versions</strong>'),
        'visible title must be a level-2 heading carrying the referenced id');
    assert.ok(body.includes('const compareTitleId = `plexistash-compare-title-${++comparePanelTitleSeq}`;'),
        'heading id must be unique per dialog instance');
    assert.ok(SRC.includes('let comparePanelTitleSeq = 0;'),
        'module-level id sequence must exist so stacked dialogs never share an id');
});
