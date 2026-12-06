import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { groupHistoryOps, summarizeVersion, snapshotSnippet } = await import(
    '../../src/js/plexiscribe/history-versions.js'
);
const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

const OPS = [
    { seq: 1, created_at: 1000, actor_id: 'u1', op: { op_type: 'set_text', block_id: 'b1' } },
    { seq: 2, created_at: 2000, actor_id: 'u1', op: { op_type: 'set_marks' } },
    { seq: 3, created_at: 3000, actor_id: 'u2', op: { op_type: 'replace_all', fullContent: '<h1>First draft</h1><p>Hello world</p>' } },
    { seq: 4, created_at: 4000, actor_id: 'u2', op: { op_type: 'set_text' } },
];

test('groupHistoryOps splits snapshots into versions, newest first', () => {
    const versions = groupHistoryOps(OPS);
    assert.equal(versions.length, 3);
    assert.equal(versions[0].actor, 'u2');
    assert.equal(versions[0].label, 'Edits');
    assert.equal(versions[1].label, 'Saved revision');
    assert.ok(versions[1].snapshot.includes('First draft'));
    assert.equal(versions[2].actor, 'u1');
    assert.equal(versions[2].ops.length, 2);
});

test('summaries and snippets describe a version', () => {
    const versions = groupHistoryOps(OPS);
    assert.match(summarizeVersion(versions[2]), /1 set_text/);
    assert.match(summarizeVersion(versions[2]), /1 set_marks/);
    assert.match(snapshotSnippet(versions[1]), /First draft Hello world/);
    assert.equal(snapshotSnippet(versions[0]), '');
});

test('history panel renders version rows with preview and restore controls', () => {
    document.body.innerHTML = '';
    const ui = createHistoryUi({ state: { artifactId: 'a1' }, restoreDocument() {} });
    const panel = ui.renderHistoryPanel(OPS);
    assert.ok(panel);
    const rows = panel.querySelectorAll('.plexiscribe-history-row');
    assert.equal(rows.length, 3);
    const restore = panel.querySelector('.plexiscribe-history-actions button:nth-child(2)');
    assert.ok(restore, 'saved versions expose a restore action');

    const previewBtn = panel.querySelector('.plexiscribe-history-actions button');
    previewBtn.click();
    const preview = panel.querySelector('.plexiscribe-history-preview');
    assert.ok(!preview.classList.contains('hidden'));
    assert.match(preview.textContent, /set_text/);

    const filter = panel.querySelector('.plexiscribe-history-filter');
    filter.value = 'u1';
    filter.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(panel.querySelectorAll('.plexiscribe-history-row').length, 1);
});

test('empty history shows a helpful message', () => {
    document.body.innerHTML = '';
    const ui = createHistoryUi({ state: { artifactId: 'a1' }, restoreDocument() {} });
    const panel = ui.renderHistoryPanel([]);
    assert.match(panel.textContent, /No saved revisions/);
});

test('restore uses the snapshot from the selected version', () => {
    document.body.innerHTML = '';
    let restored = null;
    const ui = createHistoryUi({
        state: { artifactId: 'a1' },
        restoreDocument(value) { restored = value; },
    });
    const panel = ui.renderHistoryPanel(OPS);
    const restore = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Restore');
    restore.click();
    assert.ok(restored && restored.includes('First draft'));
});
