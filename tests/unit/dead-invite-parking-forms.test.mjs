// Regression: dead-invite parking used to live only on the single button
// node runJoinRequest had disabled. Re-rendering the message list minted a
// fresh enabled "Join Server" button for the same dead invite, and the QR
// scanner forms called joinServer() directly with no parking at all, so
// every re-render and every rescan re-spent a redeem attempt on a code that
// can never succeed. A definitive refusal must now park the invite for the
// session (bare and /invite/ link forms alike): later buttons and scans of
// the same invite stay parked without reaching joinServer(), while unknown
// and network refusals never park. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
    JOIN_BUTTON_LABELS,
    applyDeadInviteParking,
    deadInviteParkingMessage,
    isDeadInviteParked,
    parkDeadInvite,
    resetDeadInviteParking,
    runJoinRequest,
} from '../../src/js/modules/servers/join-button-feedback.js';
import {
    setLastJoinError,
    takeJoinError,
} from '../../src/js/modules/servers/invite-error.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) => fs.readFileSync(path.join(here, rel), 'utf8');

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

test('parking is keyed by the normalized invite, across bare and link forms', () => {
    resetDeadInviteParking();
    assert.equal(parkDeadInvite('deadCode1', 'This invite has expired.'), true);
    assert.equal(isDeadInviteParked('deadCode1'), true);
    assert.equal(isDeadInviteParked('https://plexichat.app/invite/deadCode1'), true);
    assert.equal(isDeadInviteParked('  deadCode1  '), true);
    assert.equal(isDeadInviteParked('freshCode2'), false);
    assert.equal(isDeadInviteParked('https://plexichat.app/invite/freshCode2'), false);
    assert.equal(isDeadInviteParked(''), false, 'empty values are not an invite');
    assert.equal(isDeadInviteParked(null), false);
    assert.equal(deadInviteParkingMessage('deadCode1'), 'This invite has expired.');
    assert.equal(deadInviteParkingMessage('freshCode2'), null);
    assert.equal(parkDeadInvite(''), false, 'an empty code cannot be parked');
    resetDeadInviteParking();
    assert.equal(isDeadInviteParked('deadCode1'), false, 'reset drops every park');
});

test('a freshly rendered button for a parked invite is parked at bind time', () => {
    resetDeadInviteParking();
    parkDeadInvite('deadCode1');
    const btn = stubButton();
    assert.equal(applyDeadInviteParking(btn, 'deadCode1'), true);
    assert.equal(btn.disabled, true);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.unavailable);

    const fresh = stubButton();
    assert.equal(applyDeadInviteParking(fresh, 'freshCode2'), false);
    assert.equal(fresh.disabled, false);
    assert.equal(fresh.textContent, JOIN_BUTTON_LABELS.idle);
});

test('a definitive refusal parks the invite for the session, link form included', async () => {
    resetDeadInviteParking();
    takeJoinError();
    const first = stubButton();
    const outcome = await runJoinRequest(
        first,
        refusingJoin({ code: 'invite_revoked' }),
        () => {},
        'deadCode1',
    );
    assert.equal(outcome, 'failed');
    assert.equal(first.disabled, true);
    assert.equal(first.textContent, JOIN_BUTTON_LABELS.unavailable);
    assert.equal(isDeadInviteParked('deadCode1'), true);
    assert.equal(
        deadInviteParkingMessage('deadCode1'),
        'This invite has been revoked. Ask the server owner for a new link.',
    );

    // A re-rendered button for the same invite (link form this time) must
    // be parked without ever reaching joinServer().
    let calls = 0;
    const rerendered = stubButton();
    const second = await runJoinRequest(
        rerendered,
        async () => { calls += 1; return { id: 's1' }; },
        () => {},
        'https://plexichat.app/invite/deadCode1',
    );
    assert.equal(second, 'failed');
    assert.equal(calls, 0, 'parked invite spends no further redeem attempt');
    assert.equal(rerendered.disabled, true);
    assert.equal(rerendered.textContent, JOIN_BUTTON_LABELS.unavailable);
});

test('an unknown refusal (429) with a code does not park the invite', async () => {
    resetDeadInviteParking();
    takeJoinError();
    let calls = 0;
    const countingRefusal = async () => {
        calls += 1;
        setLastJoinError({ code: 429, message: 'Rate limit exceeded' });
        return null;
    };
    const first = stubButton();
    assert.equal(
        await runJoinRequest(first, countingRefusal, () => {}, 'busyCode1'),
        'failed',
    );
    assert.equal(isDeadInviteParked('busyCode1'), false);
    assert.equal(first.disabled, false, 'transient refusal stays retryable');

    const retry = stubButton();
    await runJoinRequest(retry, countingRefusal, () => {}, 'busyCode1');
    assert.equal(calls, 2, 'a later retry still reaches joinServer()');
});

test('a network failure with a code does not park the invite', async () => {
    resetDeadInviteParking();
    takeJoinError();
    const btn = stubButton();
    const outcome = await runJoinRequest(
        btn,
        async () => { throw new TypeError('Failed to fetch'); },
        () => {},
        'offlineCode1',
    );
    assert.equal(outcome, 'network-error');
    assert.equal(isDeadInviteParked('offlineCode1'), false);
    assert.equal(btn.disabled, false);
});

test('both in-message bind sites park at bind time and pass the code through', () => {
    const messages = readSrc('../../src/js/messages.js');
    assert.ok(
        messages.includes('applyDeadInviteParking(btn, btn.dataset.inviteCode)'),
        'messages.js parks a re-rendered join button at bind time',
    );
    assert.ok(
        messages.includes('btn.dataset.inviteCode,\n                    );'),
        'messages.js passes the invite code to runJoinRequest',
    );

    const parser = readSrc('../../src/js/modules/messages/message-parser.js');
    assert.ok(
        parser.includes('applyDeadInviteParking(btn, inviteCode)'),
        'message-parser parks a re-rendered join button at bind time',
    );
    assert.ok(
        parser.includes('inviteCode,\n                            );'),
        'message-parser passes the invite code to runJoinRequest',
    );
});

for (const rel of [
    '../../src/js/modules/servers/parts/server-join-ui.js',
    '../../src/js/modules/servers/qr-scanner.js',
]) {
    test(`the QR scanner in ${path.basename(rel)} parks dead invites instead of re-redeeming`, () => {
        const src = readSrc(rel);
        const handlerAt = src.indexOf('handleQRCode(data)');
        assert.ok(handlerAt >= 0, 'handleQRCode exists');
        const region = src.slice(handlerAt);
        const guardAt = region.indexOf('isDeadInviteParked(inviteCode)');
        const redeemAt = region.indexOf('window.joinServer(inviteCode)');
        assert.ok(guardAt >= 0, 'the parked-invite guard is present');
        assert.ok(redeemAt > guardAt, 'the guard runs before the redeem request');
        assert.ok(
            region.includes('parkDeadInvite(inviteCode, message)'),
            'a definitive refusal parks the scanned invite for the session',
        );
        assert.ok(
            region.includes('}).catch(() => {'),
            'a rejected redeem is handled, not left as an unhandled rejection',
        );
    });
}
