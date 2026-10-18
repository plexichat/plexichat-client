import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderConflictBanner } = await import('../../src/js/suite/apps/plexisum/workspace-conflict.js');

function fireClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('renderConflictBanner shows the conflict message with reload and dismiss actions', () => {
    const banner = renderConflictBanner({ message: 'Another editor changed this workbook.' });
    assert.ok(banner.classList.contains('plexisum-conflict-banner'));
    assert.equal(banner.getAttribute('role'), 'alert');
    assert.match(banner.querySelector('.plexisum-conflict-copy').textContent, /Another editor changed/);
    assert.equal(banner.querySelector('button.btn').textContent, 'Reload from server');
    assert.ok(banner.querySelector('.plexisum-conflict-dismiss'));
    // Hidden until the workspace adds ``is-open`` (avoids the display:flex
    // rule overriding the hidden attribute).
    assert.ok(!banner.classList.contains('is-open'));
});

test('renderConflictBanner fires onReload and onDismiss callbacks', () => {
    const calls = [];
    const banner = renderConflictBanner({
        message: 'conflict',
        onReload: () => calls.push('reload'),
        onDismiss: () => calls.push('dismiss'),
    });
    const [reload, dismiss] = banner.querySelectorAll('button');
    fireClick(reload);
    fireClick(dismiss);
    assert.deepEqual(calls, ['reload', 'dismiss']);
});

test('renderConflictBanner tolerates missing callbacks', () => {
    const banner = renderConflictBanner({ message: 'conflict' });
    const [reload, dismiss] = banner.querySelectorAll('button');
    fireClick(reload);
    fireClick(dismiss);
});
