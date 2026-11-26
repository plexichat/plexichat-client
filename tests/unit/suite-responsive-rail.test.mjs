import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    applyRailCollapse,
    createRailToggle,
    readCollapsePreference,
    saveCollapsePreference,
} from '../../src/js/suite/shared/responsive-rail.js';

function makeStorage() {
    const data = new Map();
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
    };
}

function makeFrame() {
    const window = new Window();
    const frame = window.document.createElement('div');
    frame.className = 'suite-frame';
    frame.innerHTML = '<aside class="suite-rail" id="suite-rail-nav"></aside>';
    const toggle = window.document.createElement('button');
    window.document.body.append(frame, toggle);
    return { frame, toggle };
}

test('collapse preference handles blocked and malformed storage', () => {
    const storage = makeStorage();
    assert.equal(readCollapsePreference(storage), null);
    assert.equal(saveCollapsePreference(storage, true), true);
    assert.equal(readCollapsePreference(storage), true);
    assert.equal(saveCollapsePreference(storage, false), true);
    assert.equal(readCollapsePreference(storage), false);
    assert.equal(readCollapsePreference(null), null);
    assert.equal(saveCollapsePreference(null, true), false);
    assert.equal(readCollapsePreference({ getItem() { throw new Error('blocked'); } }), null);
});

test('applyRailCollapse toggles the frame state and updates ARIA', () => {
    const { frame, toggle } = makeFrame();
    assert.equal(applyRailCollapse(frame, true, toggle), true);
    assert.equal(frame.classList.contains('suite-rail-collapsed'), true);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Show app rail');
    assert.equal(toggle.getAttribute('aria-controls'), 'suite-rail-nav');

    applyRailCollapse(frame, false, toggle);
    assert.equal(frame.classList.contains('suite-rail-collapsed'), false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-label'), 'Hide app rail');
    assert.equal(applyRailCollapse(null, true), false);
});

test('createRailToggle persists user overrides and follows media changes only without one', () => {
    const { frame, toggle } = makeFrame();
    const storage = makeStorage();
    const listeners = {};
    const media = {
        matches: true,
        addEventListener(type, fn) { listeners[type] = fn; },
        removeEventListener(type) { delete listeners[type]; },
    };
    const rail = createRailToggle({ frame, toggle, media, storage });
    assert.equal(rail.isCollapsed(), true, 'starts collapsed at narrow width');

    toggle.click();
    assert.equal(rail.isCollapsed(), false);
    assert.equal(readCollapsePreference(storage), false);

    // A stored override means viewport changes must not reopen the rail.
    listeners.change({ matches: true });
    assert.equal(rail.isCollapsed(), false);

    const fresh = makeStorage();
    const rail2 = createRailToggle({ frame: makeFrame().frame, toggle: makeFrame().toggle, media, storage: fresh });
    listeners.change({ matches: false });
    assert.equal(rail2.isCollapsed(), false, 'wide viewport expands the rail');

    rail.destroy();
    assert.equal(listeners.change, undefined);
});

test('createRailToggle tolerates missing nodes', () => {
    const rail = createRailToggle({});
    assert.equal(rail.toggle(), false);
    assert.equal(rail.sync(), false);
    assert.equal(rail.isCollapsed(), false);
    rail.destroy();
});
