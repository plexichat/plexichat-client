import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    DEFAULT_VIEW_MODE,
    VIEW_MODE_KEY,
    getLauncherViewMode,
    normalizeViewMode,
    renderLauncherViewToggle,
    setLauncherViewMode,
} = await import('../../src/js/suite/launcher/preferences.js');

test('view mode defaults to grid when unset, corrupt, or tampered', () => {
    window.localStorage.clear();
    assert.equal(getLauncherViewMode(), DEFAULT_VIEW_MODE);
    assert.equal(normalizeViewMode('galaxy'), 'grid');
    assert.equal(normalizeViewMode(undefined), 'grid');
    window.localStorage.setItem(VIEW_MODE_KEY, 'list');
    assert.equal(getLauncherViewMode(), 'list');
    window.localStorage.setItem(VIEW_MODE_KEY, 'LIST');
    assert.equal(getLauncherViewMode(), 'grid', 'values are bounded to known modes');
});

test('setting a view mode persists through the guarded helpers', () => {
    window.localStorage.clear();
    assert.equal(setLauncherViewMode('list'), 'list');
    assert.equal(window.localStorage.getItem(VIEW_MODE_KEY), 'list');
    assert.equal(getLauncherViewMode(), 'list');
    assert.equal(setLauncherViewMode('nonsense'), 'grid');
    assert.equal(window.localStorage.getItem(VIEW_MODE_KEY), 'grid');
});

test('blocked or throwing storage never breaks the preference read/write', () => {
    const real = globalThis.localStorage;
    globalThis.localStorage = {
        getItem() { throw new Error('denied'); },
        setItem() { throw new Error('quota'); },
    };
    try {
        assert.doesNotThrow(() => getLauncherViewMode());
        assert.equal(getLauncherViewMode(), 'grid');
        assert.doesNotThrow(() => setLauncherViewMode('list'));
    } finally {
        globalThis.localStorage = real;
    }
});

test('renderLauncherViewToggle is accessible and reports changes', () => {
    let changed = null;
    const toggle = renderLauncherViewToggle({ viewMode: 'grid', onChange: (m) => { changed = m; } });
    assert.equal(toggle.getAttribute('role'), 'group');
    const buttons = [...toggle.querySelectorAll('.plexisuite-view-toggle-btn')];
    assert.deepEqual(buttons.map((b) => b.dataset.viewMode), ['grid', 'list']);
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
    assert.equal(buttons[1].getAttribute('aria-pressed'), 'false');

    buttons[0].click();
    assert.equal(changed, null, 'clicking the active mode is a no-op');
    buttons[1].click();
    assert.equal(changed, 'list');
    assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'false');
});
