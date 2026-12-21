/**
 * UX regression: the Create Poll dialog is a retained element, and its reopen
 * path (openPollComposerGlobal -> resetPollComposerDefaults) cleared only the
 * visible error copy and the question value. A refused submit had flagged
 * #poll-question / #poll-duration through the shared field-error helper
 * (aria-invalid + aria-describedby + a correction listener), so the next open
 * presented controls that were still announced as invalid and still described
 * by the (now empty) #create-poll-error region. The sibling retained dialogs
 * (data export, forward, role) clear that state on reopen. Attribute
 * assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;

document.body.innerHTML = `
    <div id="create-poll-modal" class="modal hidden">
        <form id="create-poll-form">
            <input type="text" id="poll-message" class="form-input">
            <input type="text" id="poll-question" class="form-input">
            <div id="poll-options" class="poll-options-list"></div>
            <button type="button" id="poll-add-option-btn">+ Add Option</button>
            <input type="number" id="poll-duration" class="form-input">
            <div id="create-poll-error" class="error-message" role="alert" aria-live="assertive"></div>
            <button type="submit">Create Poll</button>
        </form>
    </div>
`;

const { flagFieldError } = await import('../../src/js/app/form-field-errors.js');
const { resetPollComposerDefaults } = await import('../../src/js/app/composer-poll.js');

const ERROR_ID = 'create-poll-error';

function fieldState(id) {
    const field = document.getElementById(id);
    const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    return {
        invalid: field.getAttribute('aria-invalid') === 'true',
        linked: ids.includes(ERROR_ID),
    };
}

test('reopening the poll composer clears the previous refusal from the retained fields', () => {
    flagFieldError('poll-question', ERROR_ID, 'Question is required');
    flagFieldError('poll-duration', ERROR_ID, 'Duration must be between 1 and 168 hours');
    assert.equal(fieldState('poll-question').invalid, true, 'precondition: question is flagged');
    assert.equal(fieldState('poll-duration').invalid, true, 'precondition: duration is flagged');

    resetPollComposerDefaults();

    for (const id of ['poll-question', 'poll-duration']) {
        const state = fieldState(id);
        assert.equal(state.invalid, false, `${id}: stale aria-invalid must be cleared on reopen`);
        assert.equal(state.linked, false, `${id}: stale error link must be cleared on reopen`);
    }
    assert.equal(document.getElementById(ERROR_ID).textContent, '',
        'the retained error region carries no stale copy');
});
