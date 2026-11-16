import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { versionKey, labelOf } = await import('../../src/js/plexiscribe/history-versions.js');
const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

const OPS = [
    { seq: 1, created_at: 1000, actor_id: 'u1', op: { op_type: 'set_text' } },
    { seq: 2, created_at: 3000, actor_id: 'u2', op: { op_type: 'replace_all', fullContent: '<h1>Brief</h1>' } },
];

test('versionKey is stable and labelOf falls back to the generated label', () => {
    const key = versionKey({ created_at: 1000, actor: 'u1' });
    assert.equal(key, '1000:u1');
    assert.equal(labelOf({ created_at: 1000, actor: 'u1', label: 'Edits' }, {}), 'Edits');
    assert.equal(labelOf({ created_at: 1000, actor: 'u1', label: 'Edits' }, { [key]: 'Milestone' }), 'Milestone');
});

test('a checkpoint can be named from the history panel and the name persists', () => {
    document.body.innerHTML = '';
    const state = { artifactId: 'a1' };
    const ui = createHistoryUi({ state, restoreDocument() {} });
    const panel = ui.renderHistoryPanel(OPS);
    const input = panel.querySelector('.plexiscribe-history-label-input');
    assert.ok(input, 'a label field is offered for each checkpoint');
    input.value = 'Draft approved';
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(panel.querySelector('.plexiscribe-history-label').textContent, /Draft approved/);
    assert.ok(Object.values(state.historyLabels).includes('Draft approved'));
    // Re-render from the same ops: the custom label survives grouping.
    const again = ui.renderHistoryPanel(OPS);
    assert.match(again.querySelector('.plexiscribe-history-label').textContent, /Draft approved/);
});
