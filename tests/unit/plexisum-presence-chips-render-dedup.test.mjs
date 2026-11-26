// Regression: the PlexiSum workspace presence-chip strip was rebuilt from
// scratch on every refreshPresence() call, including the 20s presence
// heartbeat where the viewer list is unchanged. Unrelated refresh cycles
// churned the whole strip and every chip handler. This test counts strip
// appends as a scalar only; it never deep-diffs DOM objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};
window.WebSocketManager = { isConnected: () => true };

const { installRealtime } = await import('../../src/js/suite/apps/plexisum/workspace/realtime.js');

function harness() {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    const toolbar = document.createElement('div');
    const statusBar = document.createElement('div');
    const gridHost = document.createElement('div');
    root.append(toolbar, statusBar, gridHost);
    document.body.appendChild(root);

    const state = {
        workbookId: 'wb-1',
        presence: [
            { user_id: 1, username: 'Ada' },
            { user_id: 2, username: 'Grace' },
        ],
        cells: new Map(),
        selectedRow: 0,
        selectedColumn: 0,
    };
    const api = {};
    installRealtime({ state, root, toolbar, api, gridHost, statusBar, statusEl: statusBar });

    // First render mounts one chip per viewer; count it as a scalar.
    api.renderPresenceChips();
    const strip = toolbar.querySelector('.plexisum-presence');
    const baseline = strip.children.length;
    let appends = 0;
    const realAppend = strip.appendChild.bind(strip);
    strip.appendChild = (node) => { appends += 1; return realAppend(node); };

    return { state, api, strip, baseline, get appends() { return appends; } };
}

const ada = () => ({ user_id: 1, username: 'Ada' });
const grace = () => ({ user_id: 2, username: 'Grace' });

test('an unchanged viewer list does not rebuild the presence strip', () => {
    const h = harness();
    assert.equal(h.baseline, 2, 'first render mounts one chip per viewer');

    // A heartbeat re-fetch returns a fresh array with the same viewers, and
    // unrelated state (revision, dirty flag) may change in the same cycle.
    h.state.revision = 42;
    h.state.dirty = true;
    h.state.presence = [ada(), grace()];
    h.api.renderPresenceChips();
    assert.equal(h.appends, 0, 'identical presence signature must not rebuild the strip');
});

test('a real viewer change rebuilds the strip exactly once', () => {
    const h = harness();
    h.state.presence = [ada(), grace(), { user_id: 3, username: 'Lin' }];
    h.api.renderPresenceChips();
    assert.equal(h.appends, 3, 'adding a viewer rebuilds one chip per viewer');

    h.state.presence = [ada(), { user_id: 2, username: 'Grace Hopper' }];
    h.api.renderPresenceChips();
    assert.equal(h.appends, 5, 'a display-name change rebuilds once');
});

test('an externally cleared presence strip forces a rebuild', () => {
    const h = harness();
    h.strip.innerHTML = '';
    h.api.renderPresenceChips();
    assert.equal(h.appends, h.baseline, 'a cleared strip cannot reuse the memoized signature');
});
