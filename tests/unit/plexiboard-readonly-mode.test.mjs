/**
 * PlexiBoard read-only mode: permission resolution, explicit banner, and
 * reversible disabling of editing affordances without touching nav controls.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    BOARD_EDIT_PERMISSION,
    boardAccessModel,
    canEditBoard,
    isWorkspaceReadOnly,
    normalizeBoardPermission,
    renderReadOnlyBanner,
    setWorkspaceReadOnly,
} = await import('../../src/js/suite/apps/plexiboard/readonly-mode.js');

const { renderToolPalette } = await import('../../src/js/suite/apps/plexiboard/tools.js');

test('edit permission is explicit and fails closed', () => {
    assert.equal(BOARD_EDIT_PERMISSION, 'artifact.edit');
    assert.equal(normalizeBoardPermission(' ARTIFACT.EDIT '), 'artifact.edit');
    assert.equal(normalizeBoardPermission('artifact.view'), 'artifact.view');
    assert.equal(canEditBoard(), false);
    assert.equal(canEditBoard({ permissions: ['artifact.view'] }), false);
    assert.equal(canEditBoard({ permissions: ['artifact.read', 'artifact.edit'] }), true);
    assert.equal(canEditBoard({ permissions: ['artifact.*'] }), true);
    assert.equal(canEditBoard({ permissions: ['*'] }), true);
    assert.equal(canEditBoard({ role: 'viewer' }), false);
    assert.equal(canEditBoard({ role: 'editor' }), true);
    assert.equal(canEditBoard({ permissionFlags: { 'artifact.edit': true } }), true);
    assert.equal(canEditBoard({ permissions: ['artifact.edit'], explicit: false }), false,
        'an explicit deny overrides other grants');
});

test('access model produces a clear reason for the banner', () => {
    const denied = boardAccessModel({ permissions: ['artifact.view'] });
    assert.equal(denied.mode, 'readonly');
    assert.match(denied.bannerText, /view-only/i);
    const allowed = boardAccessModel({ permissions: ['artifact.edit'] });
    assert.equal(allowed.mode, 'edit');
    assert.equal(allowed.bannerText, null);

    const banner = renderReadOnlyBanner({ reason: 'No edit rights', boardTitle: 'Roadmap' });
    assert.equal(banner.getAttribute('role'), 'note');
    assert.match(banner.textContent, /View-only board/);
    assert.match(banner.textContent, /Roadmap/);
    assert.equal(banner.querySelector('img'), null, 'board title is text, not markup');
});

test('setWorkspaceReadOnly disables editing controls but leaves navigation alone', () => {
    const root = document.createElement('div');
    const palette = renderToolPalette({ onSelect: () => {} });
    root.appendChild(palette);
    const undo = document.createElement('button');
    undo.className = 'plexiboard-undo';
    const back = document.createElement('button');
    back.className = 'plexiboard-back';
    const zoom = document.createElement('button');
    zoom.className = 'plexiboard-zoom-in';
    root.append(undo, back, zoom);

    setWorkspaceReadOnly(root, { permissions: ['artifact.view'], boardTitle: 'Roadmap' });
    assert.equal(isWorkspaceReadOnly(root), true);
    assert.equal(root.dataset.readonly, 'true');
    assert.ok(root.querySelector('[data-readonly-banner]'));
    assert.ok([...palette.querySelectorAll('.plexiboard-tool')].every((button) => button.disabled && button.getAttribute('aria-disabled') === 'true'));
    assert.equal(undo.disabled, true);
    assert.equal(back.disabled, false, 'back navigation stays enabled');
    assert.equal(zoom.disabled, false, 'zoom controls stay enabled');
    assert.equal(root.querySelectorAll('[data-readonly-banner]').length, 1, 'banner is not duplicated');

    // Permission refresh grants editing and restores prior state.
    setWorkspaceReadOnly(root, { permissions: ['artifact.edit'] });
    assert.equal(isWorkspaceReadOnly(root), false);
    assert.equal(root.querySelector('[data-readonly-banner]'), null);
    assert.ok([...palette.querySelectorAll('.plexiboard-tool')].every((button) => !button.disabled));
    assert.equal(undo.disabled, false);
});

test('an explicit canEdit false keeps a board read-only even for owners', () => {
    const root = document.createElement('div');
    const tool = document.createElement('button');
    tool.className = 'plexiboard-tool';
    tool.disabled = false;
    root.appendChild(tool);
    setWorkspaceReadOnly(root, { role: 'owner', canEdit: false });
    assert.equal(tool.disabled, true);
    assert.equal(boardAccessModel({ role: 'owner', canEdit: false }).canEdit, false);
});
