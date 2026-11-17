/**
 * Suite home polish: app cards carry descriptions and capability hints, and
 * keyboard activation works on enabled cards only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    PLEXISUITE_APP_MANIFESTS,
    getSuiteAppManifest,
} = await import('../../src/js/suite/registry/app-manifests.js');
const {
    appDescription,
    buildAppCardViewModel,
    capabilityHintFor,
    suiteAppCardViewModels,
} = await import('../../src/js/suite/registry/app-cards.js');
const {
    renderSuiteAppCard,
    renderSuiteAppGrid,
} = await import('../../src/js/suite/home/app-cards.js');

test('every catalog app carries a description', () => {
    assert.equal(PLEXISUITE_APP_MANIFESTS.length, 6);
    for (const app of PLEXISUITE_APP_MANIFESTS) {
        assert.ok(app.description && app.description.length > 20, app.id);
        assert.match(appDescription(app), /./);
    }
    assert.equal(getSuiteAppManifest('plexiboard').capability, 'artifacts_whiteboard');
});

test('view models expose descriptions, capability hints and bounded enablement', () => {
    const views = suiteAppCardViewModels();
    assert.equal(views.length, 6);
    assert.equal(new Set(views.map((view) => view.id)).size, 6);
    assert.ok(views.every((view) => view.description.length > 0));
    const board = views.find((view) => view.id === 'plexiboard');
    assert.equal(board.capability, 'artifacts_whiteboard');
    assert.match(board.capabilityHint, /Ready|Requires|Disabled/);

    const blocked = suiteAppCardViewModels(undefined, { artifacts_whiteboard: false })
        .find((view) => view.id === 'plexiboard');
    assert.equal(blocked.enabled, false, 'a false capability flag disables the card');
    const configurationBlocked = buildAppCardViewModel({
        id: 'plexiboard', capability: 'artifacts_whiteboard', availability: 'unavailable',
        capabilityState: { state: 'disabled_by_license' },
    });
    assert.equal(configurationBlocked.enabled, false);
    assert.equal(capabilityHintFor({ availability: 'evaluation' }), 'Evaluation mode');
    assert.equal(capabilityHintFor({ capabilityState: { state: 'disabled_by_config' } }), 'Disabled by config');
});

test('renderSuiteAppCard renders description, hint and aria metadata', () => {
    const view = buildAppCardViewModel(getSuiteAppManifest('plexiboard'));
    const card = renderSuiteAppCard(view);
    assert.equal(card.tagName, 'BUTTON');
    assert.equal(card.dataset.appId, 'plexiboard');
    assert.match(card.getAttribute('aria-label'), /infinite canvas/i);
    assert.match(card.querySelector('.plexisuite-app-description').textContent, /infinite canvas/i);
    assert.equal(card.querySelector('.plexisuite-app-capability-hint').dataset.capabilityHint, '');
    assert.equal(card.querySelector('.plexisuite-app-icon i').className, 'ph ph-chalkboard');
});

test('mouse and keyboard activation both fire, once, on enabled cards', () => {
    const activated = [];
    const card = renderSuiteAppCard(buildAppCardViewModel(getSuiteAppManifest('plexiboard')), {
        onActivate: (id) => activated.push(id),
    });
    card.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    card.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    card.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    card.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
    assert.deepEqual(activated, ['plexiboard', 'plexiboard', 'plexiboard']);
});

test('disabled cards cannot be activated and the grid renders all apps', () => {
    let activated = 0;
    const disabled = renderSuiteAppCard(
        buildAppCardViewModel(getSuiteAppManifest('plexiboard'), { artifacts_whiteboard: false }),
        { onActivate: () => { activated += 1; } },
    );
    assert.equal(disabled.disabled, true);
    assert.equal(disabled.getAttribute('aria-disabled'), 'true');
    disabled.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    disabled.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(activated, 0);

    const grid = renderSuiteAppGrid();
    assert.equal(grid.querySelectorAll('.plexisuite-app-card').length, 6);
});
