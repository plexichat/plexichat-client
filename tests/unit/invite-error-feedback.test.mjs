// Usability regression: a failed invite join/lookup used to produce one
// catch-all message ("invalid, expired, revoked, or already fully used") even
// when the server supplied an explicit error code/reason. These tests are
// scalar-only: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    classifyInviteError,
    describeInviteError,
    setLastJoinError,
    takeJoinError,
    INVITE_ERROR_MESSAGES,
} from '../../src/js/modules/servers/invite-error.js';

test('machine-readable codes classify without relying on message text', () => {
    assert.equal(classifyInviteError({ code: 'invite_expired' }), 'expired');
    assert.equal(classifyInviteError({ code: 'invite_max_uses' }), 'max_uses');
    assert.equal(classifyInviteError({ code: 'invite_revoked' }), 'revoked');
    assert.equal(classifyInviteError({ code: 410 }), 'expired');
    assert.equal(classifyInviteError({ reason: 'max_uses' }), 'max_uses');
});

test('legacy text-only errors still classify, and unknown errors are invalid', () => {
    assert.equal(classifyInviteError({ message: 'Invite has expired' }), 'expired');
    assert.equal(classifyInviteError({ message: 'Invite reached maximum uses' }), 'max_uses');
    assert.equal(classifyInviteError({ message: 'Invite was revoked' }), 'revoked');
    assert.equal(classifyInviteError({ message: 'something else' }), 'invalid');
    assert.equal(classifyInviteError(null), 'invalid');
});

test('the four outcomes produce distinct, actionable messages', () => {
    const messages = ['expired', 'max_uses', 'revoked', 'invalid']
        .map((kind) => describeInviteError({ code: kind }));
    assert.equal(new Set(messages).size, 4, 'no two outcomes share a message');
    for (const kind of ['expired', 'max_uses', 'revoked', 'invalid']) {
        assert.equal(describeInviteError({ code: kind }), INVITE_ERROR_MESSAGES[kind]);
    }
    assert.match(describeInviteError({ code: 'invite_max_uses' }), /maximum number of uses/i);
    assert.match(describeInviteError({ code: 'invite_expired' }), /expired/i);
});

test('the last join error is handed to the modal once, then cleared', () => {
    assert.equal(takeJoinError(), null);
    setLastJoinError({ code: 'invite_revoked' });
    assert.equal(describeInviteError(takeJoinError()), INVITE_ERROR_MESSAGES.revoked);
    assert.equal(takeJoinError(), null, 'consumed exactly once');
});
