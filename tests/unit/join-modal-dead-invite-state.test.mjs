// UX regression: the Join-a-Server modal's submit button re-enabled after
// EVERY refusal. Its handler restored "Join Server" in `finally` while the
// definitively refused (expired / revoked / use-capped) code was still in
// the #invite-code field, so every extra click -- or Enter, via implicit
// submission -- re-spent a redeem attempt against the guess budget for a
// code that can never succeed. The in-message join buttons were already
// made terminal for this case (join-button-dead-invite-state); the modal
// differs only in that its code is editable, so it must stay disabled as
// "Invite unavailable" until the field is edited to a different code.
// Scalar/stub assertions only, plus source checks for the handler wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
    reviveJoinSubmitButton,
    JOIN_BUTTON_LABELS,
    isSameInviteCode,
    normalizeInviteCode,
} from '../../src/js/modules/servers/join-button-feedback.js';

const COMPOSER_JS = fs.readFileSync(
    fileURLToPath(
        new URL('../../src/js/app/listeners-composer.js', import.meta.url),
    ),
    'utf8',
);

/** Isolate just the join-server-form region (dead-code park -> handler). */
function joinRegion(source) {
    const start = source.indexOf('let deadJoin');
    const end = source.indexOf('getElementById("create-channel-form")');
    assert.ok(start >= 0 && end > start, 'could not isolate the join-server-form region');
    return source.slice(start, end);
}

const region = joinRegion(COMPOSER_JS);

function parkedButton() {
    return { textContent: JOIN_BUTTON_LABELS.unavailable, disabled: true };
}

test('editing the code to a different value revives the parked button', () => {
    const btn = parkedButton();
    assert.equal(reviveJoinSubmitButton(btn, 'deadCode1', 'freshCode2'), true);
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
});

test('keeping the refused code leaves the button parked and disabled', () => {
    const btn = parkedButton();
    assert.equal(reviveJoinSubmitButton(btn, 'deadCode1', 'deadCode1'), false);
    assert.equal(btn.disabled, true);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.unavailable);
    // Whitespace-only edits are still the same dead code.
    assert.equal(reviveJoinSubmitButton(btn, 'deadCode1', '  deadCode1  '), false);
    assert.equal(btn.disabled, true);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.unavailable);
});

test('normalizeInviteCode mirrors the code joinServer() sends', () => {
    assert.equal(normalizeInviteCode('deadCode1'), 'deadCode1');
    assert.equal(normalizeInviteCode('  deadCode1  '), 'deadCode1');
    assert.equal(normalizeInviteCode('https://plexichat.app/invite/deadCode1'), 'deadCode1');
    assert.equal(normalizeInviteCode('  https://plexichat.app/invite/deadCode1  '), 'deadCode1');
    assert.equal(normalizeInviteCode(null), '');
    assert.equal(normalizeInviteCode(undefined), '');
});

test('the /invite/ link form of the parked code does not revive the button', () => {
    // The modal hint offers both forms, and joinServer() strips the
    // /invite/ prefix, so the link form is the same dead invite: it must
    // stay parked in either direction, or re-pasting the link (or the
    // bare code) would re-enable a submit guaranteed to be refused.
    const fromBare = parkedButton();
    assert.equal(
        reviveJoinSubmitButton(fromBare, 'deadCode1', 'https://plexichat.app/invite/deadCode1'),
        false,
    );
    assert.equal(fromBare.disabled, true);
    assert.equal(fromBare.textContent, JOIN_BUTTON_LABELS.unavailable);
    const fromLink = parkedButton();
    assert.equal(
        reviveJoinSubmitButton(fromLink, 'https://plexichat.app/invite/deadCode1', 'deadCode1'),
        false,
    );
    assert.equal(fromLink.disabled, true);
    assert.equal(fromLink.textContent, JOIN_BUTTON_LABELS.unavailable);
});

test('the /invite/ link form of a different code still revives the button', () => {
    const btn = parkedButton();
    assert.equal(
        reviveJoinSubmitButton(btn, 'deadCode1', 'https://plexichat.app/invite/freshCode2'),
        true,
    );
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
});

test('isSameInviteCode compares invites, not raw field strings', () => {
    assert.equal(isSameInviteCode('deadCode1', 'https://plexichat.app/invite/deadCode1'), true);
    assert.equal(isSameInviteCode('https://plexichat.app/invite/deadCode1', ' deadCode1 '), true);
    assert.equal(isSameInviteCode('deadCode1', 'https://plexichat.app/invite/other99'), false);
    assert.equal(isSameInviteCode('', ''), false, 'empty values are not an invite');
    assert.equal(isSameInviteCode(null, 'deadCode1'), false);
});

test('with nothing parked, revive is a no-op', () => {
    const btn = parkedButton();
    assert.equal(reviveJoinSubmitButton(btn, null, 'anything'), false);
    assert.equal(btn.disabled, true);
    assert.equal(btn.textContent, JOIN_BUTTON_LABELS.unavailable);
    assert.equal(reviveJoinSubmitButton(null, 'deadCode1', 'freshCode2'), false);
});

test('the modal handler parks only a definitive refusal, recorded once', () => {
    const classifyAt = region.indexOf('isDefinitiveInviteRefusal(joinError)');
    const parkAt = region.indexOf('deadJoin = { code, error: joinError }');
    assert.ok(classifyAt >= 0, 'the refusal is classified before parking');
    assert.ok(parkAt > classifyAt, 'only a definitive refusal parks the code');
    assert.match(
        region,
        /const joinError = takeJoinError\(\);/,
        'the one-shot join error is consumed exactly once per refusal',
    );
    assert.match(
        region,
        /describeInviteError\(joinError\)/,
        'the inline field error still explains the specific reason',
    );
});

test('the finally block keeps a definitively refused submit disabled as unavailable', () => {
    const finallyAt = region.indexOf('finally {');
    assert.ok(finallyAt >= 0, 'the settle block is present');
    const settle = region.slice(finallyAt);
    assert.match(
        settle,
        /if \(refusedDead\) \{[\s\S]*?submitBtn\.disabled = true;[\s\S]*?JOIN_BUTTON_LABELS\.unavailable/,
        'a definitive refusal must not restore the inviting idle button',
    );
    assert.match(
        settle,
        /submitBtn\.disabled = false;/,
        'retryable outcomes still restore the enabled button',
    );
});

test('Enter-key resubmission of the parked code never reaches joinServer', () => {
    const guardAt = region.indexOf('isSameInviteCode(code, deadJoin.code)');
    const redeemAt = region.indexOf('await window.joinServer(code)');
    assert.ok(guardAt >= 0, 'the parked-code guard is present');
    assert.ok(redeemAt > guardAt, 'the guard runs before the redeem request');
});

test('editing #invite-code revives the button and clears the park', () => {
    assert.match(region, /addEventListener\("input"/, 'an input listener watches the code field');
    assert.match(region, /e\.target\?\.id !== "invite-code"/, 'only code edits can revive');
    assert.match(
        region,
        /reviveJoinSubmitButton\(btn, deadJoin\.code, e\.target\.value\)/,
        'revival compares against the refused code',
    );
    assert.match(region, /deadJoin = null;/, 'the park clears once a new code revives the button');
});
