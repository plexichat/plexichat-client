// Perf regression: the Plexiboard participant roster strip was rebuilt from
// scratch on every presence frame (applyRemotePresence -> renderParticipants),
// including replayed/reconnected frames where the same people were still
// present and only their `ts` was refreshed. That churned every chip node and
// its handlers for no visible change. This test counts strip appends as a
// scalar only; it never deep-diffs DOM objects (happy-dom deep-diff OOMs here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

const MODAL_ID = 'wb';

function harness() {
    document.body.innerHTML = '';
    const host = document.createElement('div');
    host.id = MODAL_ID + '-participants';
    document.body.appendChild(host);

    const participants = new Map([
        ['u1', { name: 'Ada', color: '#ff0000', ts: Date.now() }],
        ['u2', { name: 'Grace', color: '#00ff00', ts: Date.now() }],
    ]);
    const ctx = {
        MODAL_ID,
        SNAPSHOT_INTERVAL_MS: 1000,
        CURSOR_THROTTLE_MS: 16,
        MAX_CURSORS_AGE_MS: 60000,
        state: { participants },
        $: (id) => document.getElementById(id),
    };
    const api = createCollab(ctx);

    // First render mounts one chip per participant; count appends as a scalar.
    api.renderParticipants();
    const baseline = host.children.length;
    let appends = 0;
    const realAppend = host.appendChild.bind(host);
    host.appendChild = (node) => { appends += 1; return realAppend(node); };
    return { host, participants, api, baseline, get appends() { return appends; } };
}

test('an unchanged roster does not rebuild the participant strip', () => {
    const h = harness();
    assert.equal(h.baseline, 2, 'first render mounts one chip per participant');

    // A replayed/duplicate presence frame refreshes ts but not name or colour.
    h.participants.get('u1').ts = Date.now();
    h.participants.get('u2').ts = Date.now();
    h.api.renderParticipants();
    assert.equal(h.appends, 0, 'identical visible roster must not rebuild the strip');
});

test('a real roster change rebuilds the strip exactly once', () => {
    const h = harness();
    h.participants.set('u3', { name: 'Lin', color: '#0000ff', ts: Date.now() });
    h.api.renderParticipants();
    assert.equal(h.appends, 3, 'adding a participant rebuilds one chip per participant');

    h.participants.get('u2').name = 'Grace Hopper';
    h.api.renderParticipants();
    assert.equal(h.appends, 6, 'a display-name change rebuilds all chips once');
});

test('an externally cleared participant strip forces a rebuild', () => {
    const h = harness();
    h.host.innerHTML = '';
    h.api.renderParticipants();
    assert.equal(h.appends, h.baseline, 'a cleared strip cannot reuse the memoized signature');
});
