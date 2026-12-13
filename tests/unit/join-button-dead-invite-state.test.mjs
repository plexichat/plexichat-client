// UX regression: a stored/fresh invite embed whose invite is already dead
// (expired, revoked or use-capped) showed an enabled "Join Server" button.
// After the redeem was definitively refused, runJoinRequest restored the
// idle label and re-enabled it, so the dead invite looked joinable forever
// and every extra click re-spent a redeem attempt. A definitive refusal
// must now leave the button disabled as "Invite unavailable"; unknown or
// connectivity refusals stay retryable. Scalar/stub assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    runJoinRequest,
    JOIN_BUTTON_LABELS,
} from '../../src/js/modules/servers/join-button-feedback.js';
import {
    isDefinitiveInviteRefusal,
    setLastJoinError,
    takeJoinError,
} from '../../src/js/modules/servers/invite-error.js';

function stubButton() {
    const attrs = Object.create(null);
    return {
        textContent: JOIN_BUTTON_LABELS.idle,
        disabled: false,
        attrs,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return k in attrs ? attrs[k] : null; },
        removeAttribute(k) { delete attrs[k]; },
    };
}

// Simulate window.joinServer: record the refusal, then resolve falsy.
const refusingJoin = (error) => async () => {
    setLastJoinError(error);
    return null;
};

test('classifier: only expired / max_uses / revoked refusals are definitive', () => {
    assert.equal(isDefinitiveInviteRefusal({ code: 'invite_expired' }), true);
    assert.equal(isDefinitiveInviteRefusal({ code: 'invite_max_uses' }), true);
    assert.equal(isDefinitiveInviteRefusal({ code: 'invite_revoked' }), true);
    // The backend collapses every dead-invite state onto this static 404.
    assert.equal(
        isDefinitiveInviteRefusal({ code: 404, message: 'Invite not found or expired' }),
        true,
    );
    assert.equal(isDefinitiveInviteRefusal({ code: 429, message: 'Rate limit exceeded' }), false);
    assert.equal(isDefinitiveInviteRefusal({ code: 403, message: 'Access denied' }), false);
    assert.equal(isDefinitiveInviteRefusal({ code: 500, message: 'boom' }), false);
    assert.equal(isDefinitiveInviteRefusal({ code: 0, message: 'Failed to fetch' }), false);
    assert.equal(isDefinitiveInviteRefusal(null), false);
});

for (const [name, error] of [
    ['expired', { code: 'invite_expired' }],
    ['revoked', { code: 'invite_revoked' }],
    ['use-capped', { code: 'invite_max_uses' }],
    ['collapsed backend 404', { code: 404, message: 'Invite not found or expired' }],
]) {
    test(`a ${name} invite ends disabled as "Invite unavailable", not re-enabled`, async () => {
        takeJoinError();
        const btn = stubButton();
        const reported = [];
        const outcome = await runJoinRequest(btn, refusingJoin(error), (m) => reported.push(m));
        assert.equal(outcome, 'failed');
        assert.equal(btn.disabled, true, 'dead invite must not invite another click');
        assert.equal(btn.textContent, JOIN_BUTTON_LABELS.unavailable);
        assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared on settle');
        assert.equal(reported.length, 0, 'joinServer already toasted the reason');
        assert.equal(takeJoinError(), null, 'refusal record consumed exactly once');
    });
}

test('an unknown refusal (429) restores the retryable idle button', async () => {
    takeJoinError();
    const btn = stubButton();
    const outcome = await runJoinRequest(
        btn,
        refusingJoin({ code: 429, message: 'Rate limit exceeded' }),
        () => {},
    );
    assert.equal(outcome, 'failed');
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
});

test('a refusal with no recorded error restores the idle button (existing contract)', async () => {
    takeJoinError();
    const btn = stubButton();
    const outcome = await runJoinRequest(btn, async () => null, () => {});
    assert.equal(outcome, 'failed');
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
});

test('a network failure still restores the idle button and reports once', async () => {
    takeJoinError();
    const btn = stubButton();
    const reported = [];
    const outcome = await runJoinRequest(
        btn,
        async () => { throw new TypeError('Failed to fetch'); },
        (m) => reported.push(m),
    );
    assert.equal(outcome, 'network-error');
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
    assert.equal(reported.length, 1);
});
