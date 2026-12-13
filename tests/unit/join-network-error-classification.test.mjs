// Usability regression: a join attempt that never reached the server was
// classified as an invalid invite. The API layer resolves a failed fetch /
// timeout with the synthetic `{ code: 0, message: 'Failed to fetch' }`, and the
// classifier's final fallback turned that into "This invite code is invalid",
// so offline users were told to check a link that was fine (and the join modal
// flagged the invite field aria-invalid). A request with no response is a
// connectivity reason, not an invite reason.
//
// Scalar assertions only: no happy-dom DOM construction or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    INVITE_ERROR_MESSAGES,
    classifyInviteError,
    describeInviteError,
} from '../../src/js/modules/servers/invite-error.js';
import { JOIN_NETWORK_ERROR_MESSAGE } from '../../src/js/modules/servers/join-button-feedback.js';

test('a request that never got a response is a network failure, not an invalid invite', () => {
    // The client mints code 0 when fetch rejects, the request times out or the
    // target is refused; the message is the browser's wording.
    assert.equal(classifyInviteError({ code: 0, message: 'Failed to fetch' }), 'network');
    assert.equal(classifyInviteError({ code: '0', message: 'Session ended' }), 'network');
    // Raw rejection objects can reach the classifier without a code.
    assert.equal(classifyInviteError({ message: 'Failed to fetch' }), 'network');
    assert.equal(classifyInviteError({ message: 'Load failed' }), 'network');
    assert.equal(classifyInviteError({ message: 'NetworkError when attempting to fetch resource.' }), 'network');
    assert.equal(classifyInviteError({ message: 'The operation was aborted' }), 'network');
});

test('the network reason has its own actionable message', () => {
    const message = describeInviteError({ code: 0, message: 'Failed to fetch' });
    assert.equal(message, INVITE_ERROR_MESSAGES.network);
    assert.match(message, /connection/i, 'the copy tells the user what to check');
    assert.doesNotMatch(message, /invalid|expired|revoked/i, 'it does not blame the invite');
});

test('all five reasons stay distinct', () => {
    const messages = ['expired', 'max_uses', 'revoked', 'invalid', 'network']
        .map((kind) => INVITE_ERROR_MESSAGES[kind]);
    assert.equal(new Set(messages).size, messages.length, 'no two reasons share a message');
    for (const kind of ['expired', 'max_uses', 'revoked', 'invalid']) {
        assert.equal(describeInviteError({ code: kind }), INVITE_ERROR_MESSAGES[kind]);
    }
    assert.equal(describeInviteError({ code: 0 }), INVITE_ERROR_MESSAGES.network);
});

test('server-supplied invite reasons still classify as before', () => {
    assert.equal(classifyInviteError({ code: 410, message: 'Invite expired' }), 'expired');
    assert.equal(classifyInviteError({ code: 'invite_expired' }), 'expired');
    assert.equal(classifyInviteError({ code: 'invite_max_uses' }), 'max_uses');
    assert.equal(classifyInviteError({ reason: 'max_uses' }), 'max_uses');
    assert.equal(classifyInviteError({ code: 'invite_revoked' }), 'revoked');
    assert.equal(classifyInviteError({ message: 'Invite has expired' }), 'expired');
    assert.equal(classifyInviteError(null), 'invalid');
    assert.equal(classifyInviteError({ message: 'something else' }), 'invalid');
});

test('missing codes are not mistaken for the no-response code', () => {
    // Number(null) === 0, so a null/absent code must not be read as code 0.
    assert.equal(classifyInviteError({ code: null, message: 'Invite not found' }), 'invalid');
    assert.equal(classifyInviteError({ code: undefined, message: 'Invite not found' }), 'invalid');
});

test('the in-message join button shares the same network copy', () => {
    assert.equal(JOIN_NETWORK_ERROR_MESSAGE, INVITE_ERROR_MESSAGES.network);
    assert.match(JOIN_NETWORK_ERROR_MESSAGE, /check your connection/i);
});
