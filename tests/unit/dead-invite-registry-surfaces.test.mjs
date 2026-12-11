// Regression: the session dead-invite registry (join-button-feedback.js)
// was consulted only by in-message join buttons and the QR scanners. The
// Join-a-Server modal kept a purely local park, and the invite deep-link
// handler (handleInviteCode) had no parking at all, so a dead invite
// parked by one surface was re-redeemed by the others, and a definitive
// refusal on those surfaces never parked for later buttons/scans/links.
// Both surfaces must now consult the registry before redeeming and park
// their own definitive refusals into it. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
    deadInviteParkingMessage,
    isDeadInviteParked,
    parkDeadInvite,
    resetDeadInviteParking,
} from '../../src/js/modules/servers/join-button-feedback.js';
import { describeInviteError } from '../../src/js/modules/servers/invite-error.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) => fs.readFileSync(path.join(here, rel), 'utf8');

test('a parked reason round-trips through the error classifier', () => {
    // The modal adopts a registry park as deadJoin.error = {message}; the
    // re-rendered field error must still name the same definitive reason.
    resetDeadInviteParking();
    for (const error of [
        { code: 'invite_expired' },
        { code: 'invite_revoked' },
        { code: 'invite_max_uses' },
    ]) {
        const message = describeInviteError(error);
        parkDeadInvite('deadCode1', message);
        assert.equal(isDeadInviteParked('https://plexichat.app/invite/deadCode1'), true);
        assert.equal(deadInviteParkingMessage('deadCode1'), message);
        assert.equal(
            describeInviteError({ message: deadInviteParkingMessage('deadCode1') }),
            message,
            'the parked message re-classifies to itself',
        );
        resetDeadInviteParking();
    }
    assert.equal(isDeadInviteParked('deadCode1'), false);
});

test('the join modal consults the registry before redeeming and parks into it', () => {
    const src = readSrc('../../src/js/app/listeners-composer.js');
    const regionStart = src.indexOf('let deadJoin');
    const regionEnd = src.indexOf('getElementById("create-channel-form")');
    assert.ok(regionStart >= 0 && regionEnd > regionStart, 'join region found');
    const region = src.slice(regionStart, regionEnd);

    const guardAt = region.indexOf('isDeadInviteParked(code)');
    const redeemAt = region.indexOf('await window.joinServer(code)');
    assert.ok(guardAt >= 0, 'the modal checks the shared parking registry');
    assert.ok(redeemAt > guardAt, 'the registry guard runs before the redeem request');
    assert.ok(
        region.includes('deadInviteParkingMessage(code)'),
        'the modal explains the recorded parked reason',
    );
    assert.ok(
        region.includes('applyDeadInviteParking(submitBtn, code)'),
        'the modal parks its submit button for a registry-parked code',
    );

    const classifyAt = region.indexOf('isDefinitiveInviteRefusal(joinError)');
    const parkAt = region.indexOf('parkDeadInvite(code, describeInviteError(joinError))');
    assert.ok(classifyAt >= 0, 'the modal still classifies the refusal');
    assert.ok(parkAt > classifyAt, 'a definitive modal refusal parks into the shared registry');
});

for (const rel of [
    '../../src/js/modules/servers/parts/server-unread-create.js',
    '../../src/js/modules/servers/server-actions.js',
]) {
    test(`the invite deep link in ${path.basename(rel)} uses the parking registry`, () => {
        const src = readSrc(rel);
        const handlerAt = src.indexOf('async function handleInviteCode(code)');
        assert.ok(handlerAt >= 0, 'handleInviteCode exists');
        const region = src.slice(handlerAt);

        const guardAt = region.indexOf('isDeadInviteParked(inviteCode)');
        const probeAt = region.indexOf('PlexiAPI.getInvite(inviteCode)');
        const redeemAt = region.indexOf('window.joinServer(inviteCode)');
        assert.ok(guardAt >= 0, 'the deep link checks the shared parking registry');
        assert.ok(probeAt > guardAt, 'a parked invite is not even re-probed');
        assert.ok(redeemAt > guardAt, 'the registry guard runs before the redeem request');
        assert.ok(
            region.includes('deadInviteParkingMessage(inviteCode)'),
            'the deep link explains the recorded parked reason',
        );
        assert.ok(
            region.includes('parkDeadInvite(inviteCode, message)'),
            'a definitive getInvite refusal parks the deep-linked invite',
        );
        assert.ok(
            region.includes('parkDeadInvite(inviteCode, describeInviteError(refusal))'),
            'a definitive redeem refusal parks the deep-linked invite',
        );
    });
}
