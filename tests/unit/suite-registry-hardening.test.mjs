/**
 * Regression tests for the PlexiSuite registry hardening:
 *  - capability flags must fail closed for false-like JSON encodings and must
 *    never be read through the prototype chain (capability-check bypass);
 *  - app metadata and catalog length must be bounded so poisoned server data
 *    cannot blow up the view model / DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    MAX_SUITE_APP_CARDS,
    buildAppCardViewModel,
    suiteAppCardViewModels,
} = await import('../../src/js/suite/registry/app-cards.js');
const {
    capabilityFlagFrom,
    normalizeCapabilityFlag,
    resolveAppCapability,
} = await import('../../src/js/suite/registry/capability.js');
const { renderSuiteAppGrid } = await import('../../src/js/suite/home/app-cards.js');

const BOARD = 'artifacts_whiteboard';

test('false-like capability flags are recognized instead of re-enabling an app', () => {
    for (const encoded of [0, '0', 'false', 'FALSE', 'no', 'off', '', {}]) {
        assert.equal(normalizeCapabilityFlag(encoded), false, `flag ${JSON.stringify(encoded)} must deny`);
    }
    for (const encoded of [true, 1, '1', 'true']) {
        assert.equal(normalizeCapabilityFlag(encoded), true, `flag ${JSON.stringify(encoded)} must allow`);
    }
    assert.equal(normalizeCapabilityFlag(undefined), undefined);
    assert.equal(normalizeCapabilityFlag(null), undefined);
});

test('resolveAppCapability cannot be bypassed with a false-like flag and prototype flags are ignored', () => {
    // An "available" state plus a 0/"false" flag used to fall through to the
    // state check and incorrectly report the app as allowed.
    for (const encoded of [0, '0', 'false', {}]) {
        const resolved = resolveAppCapability('plexiboard', {
            availability: 'available',
            state: 'available',
            flags: { [BOARD]: encoded },
        });
        assert.equal(resolved.allowed, false, `flag ${JSON.stringify(encoded)} must keep the app disabled`);
    }

    const polluted = Object.create({ [BOARD]: true });
    polluted.unrelated = true;
    const inherited = resolveAppCapability('plexiboard', {
        availability: 'unavailable',
        flags: polluted,
    });
    assert.equal(inherited.allowed, false, 'a flag on the prototype must not grant access');
    assert.equal(capabilityFlagFrom(polluted, BOARD), undefined);

    // A genuine explicit false still denies, and an explicit true still allows.
    assert.equal(resolveAppCapability('plexiboard', {
        availability: 'available', flags: { [BOARD]: false },
    }).allowed, false);
    assert.equal(resolveAppCapability('plexiboard', {
        availability: 'unavailable', flags: { [BOARD]: true },
    }).allowed, true);
});

test('app card view models fail closed on false-like capability flags', () => {
    const base = {
        id: 'plexiboard', label: 'Board', capability: BOARD, availability: 'available',
    };
    for (const encoded of [0, '0', 'false', 'no', {}]) {
        const vm = buildAppCardViewModel(base, { [BOARD]: encoded });
        assert.equal(vm.enabled, false, `flag ${JSON.stringify(encoded)} must disable the card`);
    }
    const allowed = buildAppCardViewModel(base, { [BOARD]: true });
    assert.equal(allowed.enabled, true);
    const absent = buildAppCardViewModel(base);
    assert.equal(absent.enabled, true, 'an absent flag still defers to availability');
});

test('catalog length and metadata strings are bounded', () => {
    const huge = 'X'.repeat(5000);
    const apps = Array.from({ length: MAX_SUITE_APP_CARDS * 4 }, (_, index) => ({
        id: `app-${index}`,
        label: huge,
        fullLabel: huge,
        icon: huge,
        color: huge,
        description: huge,
    }));

    const views = suiteAppCardViewModels(apps);
    assert.equal(views.length, MAX_SUITE_APP_CARDS);
    for (const view of views) {
        assert.ok(view.label.length <= 120);
        assert.ok(view.fullLabel.length <= 120);
        assert.ok(view.icon.length <= 64);
        assert.ok(view.color.length <= 64);
        assert.equal(view.description.length, 240);
    }
    assert.equal(suiteAppCardViewModels(null).length, 0);
});

test('the rendered grid is bounded and metadata is inserted as text, not markup', () => {
    const payload = '<img src=x onerror="globalThis.__pwned=1">';
    const apps = Array.from({ length: MAX_SUITE_APP_CARDS + 30 }, (_, index) => ({
        id: `app-${index}`,
        label: payload,
        description: payload,
        icon: payload,
        color: payload,
    }));
    const grid = renderSuiteAppGrid({ apps });
    assert.equal(grid.querySelectorAll('.plexisuite-app-card').length, MAX_SUITE_APP_CARDS);
    assert.equal(grid.querySelectorAll('img').length, 0, 'metadata must not become markup');
    assert.equal(globalThis.__pwned, undefined);
    assert.match(grid.querySelector('.plexisuite-app-label').textContent, /<img/);
});
