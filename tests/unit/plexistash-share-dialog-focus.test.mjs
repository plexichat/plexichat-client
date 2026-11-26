import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { attachFocusTrap, focusFirst } = await import('../../src/js/suite/apps/plexistash/focus-trap.js');
const { renderPermissionMatrix, readMatrixPermissions } = await import('../../src/js/suite/apps/plexistash/sharing.js');

function key(el, value, options = {}) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...options }));
}

test('permission matrix checkboxes are labelled and readable', () => {
    const matrix = renderPermissionMatrix(['preview', 'download']);
    const boxes = matrix.querySelectorAll('.plexistash-share-permission');
    assert.ok(boxes.length > 0);
    assert.match(boxes[0].getAttribute('aria-label'), /View metadata/);
    const checked = readMatrixPermissions(matrix);
    assert.ok(checked.includes('preview'));
    assert.ok(checked.includes('download'));
});

test('focus is trapped inside a share dialog with a permission matrix', () => {
    const backdrop = document.createElement('div');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const close = document.createElement('button');
    close.setAttribute('aria-label', 'Close');
    const matrix = renderPermissionMatrix(['preview']);
    const create = document.createElement('button');
    create.textContent = 'Create link';
    dialog.append(close, matrix, create);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    let escaped = 0;
    const detach = attachFocusTrap(dialog, { onEscape: () => { escaped += 1; } });
    focusFirst(dialog);
    assert.ok(document.activeElement === close, 'focus starts on the first control');

    const focusables = dialog.querySelectorAll('input:not([disabled]), button:not([disabled])');
    focusables[focusables.length - 1].focus();
    key(dialog, 'Tab');
    assert.ok(document.activeElement === close, 'Tab from last wraps to first');
    key(dialog, 'Tab', { shiftKey: true });
    assert.ok(document.activeElement === focusables[focusables.length - 1], 'Shift+Tab wraps to last');
    key(dialog, 'Escape');
    assert.equal(escaped, 1);
    detach();
    backdrop.remove();
});

test('workspace share panel is modal, focus-trapped and restores focus', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /import \{ attachFocusTrap, focusFirst \}/);
    assert.match(source, /panel\.setAttribute\('aria-modal', 'true'\)/);
    assert.match(source, /attachFocusTrap\(panel, \{ onEscape: closeSharePanel \}\)/);
    assert.match(source, /previouslyFocused\.focus\?\.\(\)/);
    assert.match(source, /focusFirst\(panel\)/);
});

test('version compare dialog moves focus into itself on open', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    const start = source.indexOf('function showVersionCompare(');
    const end = source.indexOf('async function restoreVersion(');
    assert.ok(start !== -1 && end > start, 'showVersionCompare source located');
    const body = source.slice(start, end);
    assert.match(body, /panel\.setAttribute\('role', 'dialog'\)/);
    assert.match(body, /panel\.setAttribute\('aria-modal', 'true'\)/);
    assert.match(body, /attachFocusTrap\(panel\)/);
    assert.match(body, /focusFirst\(panel\)/, 'focus moves into the compare dialog on open');
});
