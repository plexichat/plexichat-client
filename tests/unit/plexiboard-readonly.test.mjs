/**
 * PlexiBoard read-only mode: fail-closed permission checks, a clear banner,
 * and disabling of every editing control when artifact.edit is absent.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    EDIT_SCOPE,
    canEditBoard,
    enforceReadOnly,
    renderReadOnlyBanner,
} = await import('../../src/js/suite/apps/plexiboard/readonly.js');
const { renderToolPalette } = await import('../../src/js/suite/apps/plexiboard/tools.js');
const { renderHistoryControls } = await import('../../src/js/suite/apps/plexiboard/history.js');

test('the edit scope is artifact.edit and the check fails closed', () => {
    assert.equal(EDIT_SCOPE, 'artifact.edit');
    assert.equal(canEditBoard({}), false, 'no permission information denies editing');
    assert.equal(canEditBoard(null), false);
    assert.equal(canEditBoard({ my_permissions: { can_edit: true } }), true);
    assert.equal(canEditBoard({ my_permissions: { can_edit: false } }), false);
    assert.equal(canEditBoard({ scopes: ['artifact.view'] }), false);
    assert.equal(canEditBoard({ scopes: ['artifact.edit'] }), true);
    assert.equal(canEditBoard({ scopes: ['*'] }), false, 'wildcard does not grant edit');
    assert.equal(canEditBoard({ permissions: ['artifact.edit'] }), true);
});

test('ownership and forceReadOnly override the permission decision', () => {
    assert.equal(canEditBoard({ owner_id: 7 }, { currentUser: { id: '7' } }), true);
    assert.equal(canEditBoard({ owner_id: 7 }, { currentUserId: 8 }), false);
    assert.equal(canEditBoard({ my_permissions: { can_edit: true } }, { forceReadOnly: true }), false);
    assert.equal(canEditBoard({ owner_id: 7 }, { currentUserId: 7, forceReadOnly: true }), false);
});

test('renderReadOnlyBanner explains the missing permission', () => {
    const banner = renderReadOnlyBanner();
    assert.match(banner.textContent, /Read-only board/);
    assert.match(banner.textContent, /artifact\.edit/);
    assert.equal(banner.getAttribute('role'), 'note');
});

test('enforceReadOnly disables board controls and toggles the banner', () => {
    const root = document.createElement('div');
    root.appendChild(renderToolPalette());
    root.appendChild(renderHistoryControls());
    document.body.appendChild(root);

    const editable = enforceReadOnly(root, { editable: false });
    assert.equal(editable, false);
    assert.equal(root.dataset.readonly, 'true');
    assert.ok(root.querySelector('.plexiboard-readonly-banner'));
    const controls = root.querySelectorAll('button');
    assert.ok(controls.length > 0);
    assert.ok([...controls].every((button) => button.disabled && button.getAttribute('aria-disabled') === 'true'));

    enforceReadOnly(root, { editable: true });
    assert.equal(root.dataset.readonly, 'false');
    assert.equal(root.querySelector('.plexiboard-readonly-banner'), null);
    assert.ok([...root.querySelectorAll('.plexiboard-tool')].every((button) => !button.disabled));
    assert.equal(root.querySelector('.plexiboard-redo').disabled, true, 'unrelated disabled state preserved');
    root.remove();
});

test('enforceReadOnly preserves controls that were already disabled', () => {
    const root = document.createElement('div');
    const palette = renderToolPalette({ active: 'pen' });
    palette.querySelector('[data-tool="pen"]').disabled = true;
    root.appendChild(palette);
    enforceReadOnly(root, { editable: false });
    enforceReadOnly(root, { editable: true });
    assert.equal(root.querySelector('[data-tool="pen"]').disabled, true, 'original disabled state restored');
});
