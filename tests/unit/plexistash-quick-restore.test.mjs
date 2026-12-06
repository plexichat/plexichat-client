import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createQuickRestoreButton } = await import('../../src/js/suite/apps/plexistash/quick-restore.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function tick() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

test('quick restore button is labelled and invokes onRestore with its version', async () => {
    const restored = [];
    const version = { id: 12, content_type: 'text/plain' };
    const button = createQuickRestoreButton({ version, onRestore: (v) => restored.push(v.id) });
    assert.equal(button.type, 'button');
    assert.equal(button.getAttribute('aria-label'), 'Restore version 12 immediately');
    assert.equal(button.disabled, false);
    click(button);
    await tick();
    assert.deepEqual(restored, [12]);
    assert.equal(button.textContent, 'Restored');
});

test('quick restore exposes a busy state and recovers from failures', async () => {
    let attempt = 0;
    const button = createQuickRestoreButton({
        version: { id: 3 },
        onRestore: async () => {
            attempt += 1;
            if (attempt === 1) throw new Error('offline');
        },
    });
    click(button);
    assert.equal(button.getAttribute('aria-busy'), 'true');
    await tick();
    assert.equal(button.textContent, 'Retry restore');
    assert.equal(button.disabled, false);
    click(button);
    await tick();
    assert.equal(button.textContent, 'Restored');
});

test('a current version cannot be quick-restored', () => {
    const button = createQuickRestoreButton({ version: { id: 5 }, disabled: true, onRestore: () => assert.fail('must not restore') });
    assert.equal(button.disabled, true);
    click(button);
});

test('version history and workspace wire the one-click restore path', () => {
    const versions = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/versions.js', import.meta.url),
        'utf8',
    );
    assert.match(versions, /createQuickRestoreButton/);
    assert.match(versions, /onQuickRestore \|\| onRestore/);
    const workspace = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.match(workspace, /onQuickRestore: \(version\) => void restoreVersion\(version\)/);
});
