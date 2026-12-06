// Regression: createHistoryUi() builds the Restore button and label-field
// accessible names from the checkpoint label at row construction. The inline
// rename handler refreshed the visible label and the Preview button's
// aria-label but left those retained nodes naming the *previous* checkpoint,
// so renaming "Draft" to "Approved" still exposed "Restore Draft" and
// "Label for Draft" to keyboard/screen-reader users until the panel was
// rebuilt. All retained names now derive from the same resolved label in the
// rename path.
//
// Scalar/source assertions only: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url), 'utf8');

test('row construction derives every retained name from the checkpoint label', () => {
    assert.ok(SRC.includes("previewBtn.setAttribute('aria-label', 'Preview ' + displayLabel)"),
        'preview button name still derived from the initial label');
    assert.ok(SRC.includes("restoreBtn.setAttribute('aria-label', 'Restore ' + displayLabel)"),
        'restore button name still derived from the initial label');
    assert.ok(SRC.includes("labelInput.setAttribute('aria-label', 'Label for ' + displayLabel)"),
        'label field name still derived from the initial label');
});

test('the restore button is reachable from the rename handler', () => {
    assert.ok(SRC.includes('let restoreBtn = null;'),
        'restore button reference is hoisted outside the snapshot branch');
    assert.match(SRC, /if \(version\.snapshot\) \{\s*restoreBtn = document\.createElement\('button'\)/,
        'the created restore button is captured in that reference');
});

test('the rename handler refreshes all retained accessible names', () => {
    const m = SRC.match(/labelInput\.addEventListener\('change', function \(\) \{([\s\S]*?)\n        \}\);/);
    assert.ok(m, 'expected the inline label change handler');
    const body = m[1];
    assert.ok(body.includes('const named = labelOf(version, labels)'),
        'the handler resolves the new checkpoint label once');
    assert.ok(body.includes('label.textContent = named'),
        'visible label still refreshed');
    assert.ok(body.includes("previewBtn.setAttribute('aria-label', 'Preview ' + named)"),
        'preview button name still refreshed');
    assert.ok(body.includes("restoreBtn.setAttribute('aria-label', 'Restore ' + named)"),
        'restore button name refreshed from the new label');
    assert.ok(body.includes("labelInput.setAttribute('aria-label', 'Label for ' + named)"),
        'label field name refreshed from the new label');
});
