// Regression: createSplitViewUI()/buildPaneElement() names each pane's close
// button "Close pane <label>" from pane.label at construction. The relabel
// refresh path updatePaneLabels() (swapPanes, openInSecondPane, onFilesChanged)
// used to refresh only the visible .plexiscript-split-pane-label text, leaving
// the close button's aria-label naming the previous file. A screen-reader user
// navigating the pane header therefore heard a stale file name in the close
// control's accessible name. Both now derive from the same pane.label on the
// refresh path.
//
// Scalar/source assertions only: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscript/split-view-ui.js', import.meta.url), 'utf8');

test('close button is named from pane.label at construction', () => {
    assert.ok(
        SRC.includes("closeBtn.setAttribute('aria-label', 'Close pane ' + pane.label)"),
        'creation path derives the close name from pane.label',
    );
});

test('relabel refresh keeps the close accessible name in sync', () => {
    const m = SRC.match(/function updatePaneLabels\(\) \{([\s\S]*?)\n  \}/);
    assert.ok(m, 'expected updatePaneLabels implementation');
    const body = m[1];
    assert.ok(body.includes('label.textContent = pane.label'), 'visible label still refreshed');
    assert.ok(
        body.includes("closeBtn.setAttribute('aria-label', 'Close pane ' + pane.label)"),
        'close button accessible name refreshed from the new pane label',
    );
});

test('relabel refresh is scoped to the pane whose label changed', () => {
    const m = SRC.match(/function updatePaneLabels\(\) \{([\s\S]*?)\n  \}/);
    assert.ok(m, 'expected updatePaneLabels implementation');
    const body = m[1];
    assert.ok(body.includes('[data-pane-id="'), 'refresh is scoped by data-pane-id');
    assert.ok(
        body.includes("querySelector('.plexiscript-split-pane-close')"),
        'the retained close node is looked up rather than rebuilt',
    );
});
