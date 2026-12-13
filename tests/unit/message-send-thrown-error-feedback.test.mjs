/**
 * Send-failure feedback: a thrown network error from sendMessage used to
 * escape as a bare rejection with no announced error. Every composer caller
 * gates draft clearing on a null failure sentinel, so the fix must both
 * announce the failure assertively and return that sentinel.
 *
 * Plain stubs only: no happy-dom, no DOM deep-diff. Assertions are scalar
 * (return value, toast count/kind/text) plus one committed-source contract
 * check that the composer really uses null to keep the draft.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const toasts = [];
const win = {
    showToast: (message, kind) => {
        toasts.push({ message: String(message), kind: String(kind) });
    },
    stopTypingIndicator() {},
    clearReplyTo() {},
};
globalThis.window = win;
globalThis.showToast = win.showToast;
globalThis.AppState = {
    currentChannel: { id: 'channel-send-error' },
    currentUser: { id: 'user-send-error' },
    messages: {},
    relationships: [],
};
globalThis.PlexiAPI = { sendMessage: async () => ({ id: 'm-ok' }) };

await import('../../src/js/modules/messages/message-state.js');
const sendMessage = win.MessageState.sendMessage.bind(win.MessageState);

test('a thrown network error announces an error and returns the failure sentinel', async () => {
    toasts.length = 0;
    globalThis.PlexiAPI.sendMessage = async () => { throw new Error('network down'); };

    const result = await sendMessage('retry me');

    assert.equal(result, null, 'a thrown send must report failure so the draft is kept');
    assert.equal(toasts.length, 1, 'the failure must be announced, not silent');
    assert.equal(toasts[0].kind, 'error', 'the announcement is an assertive error toast');
    assert.match(toasts[0].message, /failed to send message/i);
});

test('a resolved {error} keeps the same announced-failure contract', async () => {
    toasts.length = 0;
    globalThis.PlexiAPI.sendMessage = async () => ({ error: { message: 'server exploded' } });

    const result = await sendMessage('retry me too');

    assert.equal(result, null, 'a refused send must also return the failure sentinel');
    assert.equal(toasts.length, 1, 'a refused send must be announced too');
    assert.equal(toasts[0].kind, 'error');
    assert.match(toasts[0].message, /failed to send message/i);
});

test('the composer keeps the draft when sendMessage reports the null sentinel', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const composer = execFileSync(
        'git',
        ['show', 'HEAD:src/js/app/listeners-composer.js'],
        { cwd: root, encoding: 'utf8' },
    );
    // The plain-send path bails out before settleSentDraft(), which is what
    // clears the composer draft for a delivered message.
    assert.match(
        composer,
        /if \(sent === null\) return;\s*\n\s*settleSentDraft\(/,
        'the plain-send path keeps the draft when sendMessage returns null',
    );
    assert.match(
        composer,
        /if \(sent === null\) \{\s*uploadStatus\?\.remove\(\);\s*return;\s*\}/,
        'the attachment path keeps the queue when sendMessage returns null',
    );
});
