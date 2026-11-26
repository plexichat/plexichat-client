// Regression: read-only whiteboard muted its color field with
// `.whiteboard-field.disabled` (opacity + pointer-events:none) but left the
// native color input enabled and unlabelled as disabled, so assistive tech
// still announced it as actionable. The readonly sync must mirror the visual
// state with native disabled + aria-disabled. Scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.requestAnimationFrame = () => 0;
window.showToast = () => {};

const { createOpenClose } = await import('../../src/js/whiteboard/open-close.js');

function mount() {
    document.body.innerHTML = `
        <div id="wb">
            <div class="whiteboard-field">
                <label for="wb-color"></label>
                <input type="color" id="wb-color" value="#ffffff">
            </div>
            <input type="range" id="wb-width" min="1" max="20" value="3">
        </div>
    `;
    return {
        field: document.querySelector('#wb .whiteboard-field'),
        color: document.getElementById('wb-color'),
    };
}

function open(editable) {
    const noop = () => {};
    const ctx = {
        MODAL_ID: 'wb',
        state: {},
        TOOLS: {},
        $: (id) => document.getElementById(id),
        canEdit: () => editable,
        ensureModal: noop,
        beginStroke: noop,
        resizeCanvasToDisplay: noop,
        ensureStageResizeObserver: noop,
        loadBoardFromPayload: noop,
        renderCursors: noop,
        updateUndoButtons: noop,
        updateToolButtons: noop,
        startSnapshotTimer: noop,
        startCursorReaper: noop,
        announcePresence: noop,
        onKeydown: noop,
        onKeyup: noop,
    };
    const api = createOpenClose(ctx);
    api.openWhiteboard({ id: 7, artifact_type: 'whiteboard', payload: { color: '#abcdef' } }, {});
    return ctx.state;
}

test('read-only color field is muted and announced as disabled', () => {
    const nodes = mount();
    const state = open(false);
    assert.equal(state.readOnly, true, 'board opened read-only');
    assert.equal(nodes.field.classList.contains('disabled'), true, 'field is visually muted');
    assert.equal(nodes.color.disabled, true, 'native color control is disabled');
    assert.equal(nodes.color.getAttribute('aria-disabled'), 'true', 'AT sees the control as disabled');
});

test('editable color field keeps its enabled semantics', () => {
    const nodes = mount();
    const state = open(true);
    assert.equal(state.readOnly, false, 'board opened editable');
    assert.equal(nodes.field.classList.contains('disabled'), false, 'field is not visually muted');
    assert.equal(nodes.color.disabled, false, 'native color control stays enabled');
    assert.equal(nodes.color.getAttribute('aria-disabled'), null, 'no stale aria-disabled');
});
