/**
 * PlexiBoard home controller: composed view model, pure reducers, and a home
 * surface whose capability gate disables both creation and templates.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    createBoardHomeModel,
    renderBoardHomeSurface,
    withHomeOwnership,
    withHomeSearch,
    withSelectedTemplate,
} = await import('../../src/js/suite/apps/plexiboard/home-controller.js');

const BOARDS = [
    { id: 1, title: 'Roadmap', updated_at: '2026-01-03', pinned: true, shared_with: [{ id: 2 }], owner_id: 9 },
    { id: 2, title: 'Retro', updated_at: '2026-01-05', owner_id: 9 },
    { id: 3, title: 'Old board', updated_at: '2025-01-01', pinned: true },
];

const APP = { availability: 'available', capabilityState: { state: 'available' } };

test('home model groups boards and tracks filters and result count', () => {
    const model = createBoardHomeModel({ boards: BOARDS, app: APP, currentUserId: 9 });
    assert.equal(model.canCreate, true);
    assert.equal(model.resultCount, 3);
    assert.deepEqual(model.sections.recent.map((b) => b.title), ['Retro', 'Roadmap', 'Old board']);
    assert.equal(model.sections.pinned.length, 2);
    assert.equal(model.sections.shared.length, 1);
    assert.equal(model.templates.every((t) => !t.disabled), true);

    const filtered = withHomeSearch(model, 'retro');
    assert.equal(filtered.resultCount, 1);
    assert.deepEqual(filtered.sections.recent.map((b) => b.title), ['Retro']);
    const owned = withHomeOwnership(model, 'mine');
    assert.equal(owned.resultCount, 2);
});

test('capability gating disables templates and clears an invalid selection', () => {
    const locked = createBoardHomeModel({
        boards: BOARDS,
        app: { capabilityState: { state: 'disabled_by_config' } },
        capabilityFlags: { artifacts_whiteboard: false },
    });
    assert.equal(locked.canCreate, false);
    assert.match(locked.gate.reason, /disabled by server configuration/i);
    assert.equal(locked.templates.every((t) => t.disabled), true);
    assert.equal(withSelectedTemplate(locked, 'kanban').selectedTemplate, null);

    const open = createBoardHomeModel({ boards: BOARDS, app: APP });
    assert.equal(withSelectedTemplate(open, 'diagram').selectedTemplate, 'diagram');
    assert.equal(withSelectedTemplate(open, 'missing').selectedTemplate, null);
});

test('renderBoardHomeSurface wires search, create, sections and templates', () => {
    let created = 0;
    let chosen = null;
    const model = createBoardHomeModel({ boards: BOARDS, app: APP, currentUserId: 9 });
    const root = renderBoardHomeSurface(model, {
        onCreate: () => { created += 1; },
        onTemplate: (template) => { chosen = template.id; },
    });
    assert.equal(root.dataset.app, 'plexiboard');
    assert.ok(root.querySelector('.plexiboard-search-input'));
    assert.equal(root.querySelectorAll('.plexiboard-section').length, 3);
    assert.equal(root.querySelectorAll('.plexiboard-template').length, 5);
    assert.match(root.querySelector('.plexiboard-search-status').textContent, /3 boards/);

    root.querySelector('.plexiboard-create-btn').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    root.querySelector('[data-template="kanban"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(created, 1);
    assert.equal(chosen, 'kanban');

    const locked = createBoardHomeModel({
        boards: BOARDS,
        app: { capabilityState: { state: 'disabled_by_license' } },
        capabilityFlags: { artifacts_whiteboard: false },
    });
    const lockedRoot = renderBoardHomeSurface(locked, { onCreate: () => { created += 1; } });
    assert.equal(lockedRoot.dataset.capability, 'disabled_by_license');
    assert.equal(lockedRoot.querySelector('.plexiboard-create-btn').disabled, true);
    assert.ok(lockedRoot.querySelector('.plexiboard-capability-notice'));
    assert.equal(lockedRoot.querySelectorAll('.plexiboard-template').length, 5,
        'gating disables templates instead of dropping them');
    assert.ok([...lockedRoot.querySelectorAll('.plexiboard-template')].every((card) => card.disabled));
});
