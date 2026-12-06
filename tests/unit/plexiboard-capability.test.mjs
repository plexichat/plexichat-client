/**
 * PlexiBoard create gating and the search-import regression: the New board
 * action must be disabled with an explanation when artifacts_whiteboard is off.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    BOARD_CAPABILITY,
    boardCreateGate,
    renderCapabilityNotice,
    renderNewBoardAction,
} = await import('../../src/js/suite/apps/plexiboard/capability.js');
const { filterBoards } = await import('../../src/js/suite/apps/plexiboard/search.js');
const { manifest } = await import('../../src/js/suite/apps/plexiboard/index.js');

test('the capability key and manifest agree on artifacts_whiteboard', () => {
    assert.equal(BOARD_CAPABILITY, 'artifacts_whiteboard');
    assert.equal(manifest().capability, 'artifacts_whiteboard');
    assert.ok(manifest().onboardingSteps.some((step) => /read-only/i.test(step)));
});

test('boardCreateGate allows available/evaluation apps and explicit true flags', () => {
    assert.equal(boardCreateGate({ availability: 'available' }).allowed, true);
    assert.equal(boardCreateGate({ availability: 'evaluation' }).allowed, true);
    assert.equal(boardCreateGate({ capabilityState: { state: 'evaluation' } }).allowed, true);
    assert.equal(boardCreateGate({ availability: 'unavailable' }, { artifacts_whiteboard: true }).allowed, true);
});

test('boardCreateGate denies unavailable apps with a specific reason', () => {
    const denied = boardCreateGate({
        availability: 'unavailable',
        capabilityState: { state: 'disabled_by_config' },
    });
    assert.equal(denied.allowed, false);
    assert.match(denied.reason, /disabled by server configuration/i);

    const licensed = boardCreateGate({ capabilityState: { state: 'disabled_by_license' } });
    assert.match(licensed.reason, /license/i);
    const fallback = boardCreateGate(null);
    assert.match(fallback.reason, /not enabled/i);
    const flagged = boardCreateGate({ availability: 'available' }, { artifacts_whiteboard: false });
    assert.equal(flagged.allowed, false, 'explicit false overrides an available app');
});

test('renderNewBoardAction renders a working CTA or a disabled one with explanation', () => {
    let created = 0;
    const enabled = renderNewBoardAction({ allowed: true, onCreate: () => { created += 1; } });
    enabled.querySelector('button').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(created, 1);
    assert.equal(enabled.querySelector('.plexiboard-capability-notice'), null);

    const locked = renderNewBoardAction({ allowed: false, reason: 'Requires a license' });
    const btn = locked.querySelector('button');
    assert.equal(btn.disabled, true);
    assert.equal(btn.getAttribute('aria-disabled'), 'true');
    assert.equal(btn.title, 'Requires a license');
    assert.match(locked.querySelector('.plexiboard-capability-notice').textContent, /Requires a license/);
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(created, 1, 'disabled action never fires');
    assert.match(renderCapabilityNotice('No flag').textContent, /No flag/);
});

test('boardCreateGate ignores a prototype-polluted capability allow', () => {
    // An attacker-controlled pollution of Object.prototype must not invent an
    // allow for a capability the overlay never set (own-property read only).
    Object.prototype[BOARD_CAPABILITY] = true;
    try {
        const denied = boardCreateGate({ availability: 'unavailable' });
        assert.equal(denied.allowed, false, 'polluted prototype cannot grant create');
        const stillDenied = boardCreateGate({ availability: 'unavailable' }, { other: true });
        assert.equal(stillDenied.allowed, false);
    } finally {
        delete Object.prototype[BOARD_CAPABILITY];
    }
    assert.equal(boardCreateGate({ availability: 'unavailable' }).allowed, false);
});

test('boardCreateGate normalizes false-like capability flags (no bypass)', () => {
    // JSON overlays encode a disabled capability as 0 / "false" / "off" just
    // as often as literal false. Only literal false was honoured before, so an
    // available app stayed enabled despite an explicit disable.
    for (const value of [0, '0', 'false', 'off', 'no', '', {}, []]) {
        const result = boardCreateGate({ availability: 'available' }, { [BOARD_CAPABILITY]: value });
        assert.equal(result.allowed, false, `flag ${JSON.stringify(value)} must not silently enable`);
    }
    for (const value of [1, '1', true, 'true']) {
        const result = boardCreateGate({ availability: 'unavailable' }, { [BOARD_CAPABILITY]: value });
        assert.equal(result.allowed, true, `flag ${JSON.stringify(value)} is an explicit allow`);
    }
    // Absent flags still defer to availability/state (no regression).
    assert.equal(boardCreateGate({ availability: 'available' }).allowed, true);
    assert.equal(boardCreateGate({ availability: 'available' }, { [BOARD_CAPABILITY]: null }).allowed, true);
});

test('search import resolves the shared helper (regression)', () => {
    assert.deepEqual(filterBoards([{ id: 1, title: 'Alpha' }], { search: 'alpha' }).map((b) => b.id), [1]);
});
