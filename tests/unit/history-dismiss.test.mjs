/**
 * Browser Back as an overlay dismissal path (ui/history-dismiss.js).
 *
 * Opening a drawer/sheet used to leave the back gesture pointing at the app
 * underneath: Back navigated the channel behind the panel while Escape closed
 * it. The guard pushes one marker history entry per open-overlay family, and
 * Back pops it and runs the dismiss callbacks. Closing through the UI pops the
 * marker again, and a navigation pushed above the marker is never undone.
 *
 * Exercised against a fake history: scalar state assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistoryDismiss } from '../../src/js/ui/history-dismiss.js';

const MARKER = '__pcxHistoryDismiss';

function createFakeHistory(initial = null) {
    const entries = [{ state: initial }];
    const calls = [];
    let index = 0;

    return {
        entries,
        calls,
        get state() {
            return entries[index].state;
        },
        get length() {
            return entries.length;
        },
        pushState(state) {
            entries.splice(index + 1);
            entries.push({ state });
            index = entries.length - 1;
            calls.push({ type: 'push', state });
        },
        back() {
            calls.push({ type: 'back' });
            if (index > 0) index -= 1;
        },
        /** Move to the previous entry like the browser would, return its state. */
        moveBack() {
            if (index === 0) return undefined;
            index -= 1;
            return entries[index].state;
        },
        backCalls() {
            return calls.filter((call) => call.type === 'back').length;
        },
        pushCalls() {
            return calls.filter((call) => call.type === 'push').length;
        },
    };
}

function setup(initial = null) {
    const history = createFakeHistory(initial);
    const guard = createHistoryDismiss({ getHistory: () => history });
    return { history, guard };
}

test('Back dismisses a registered overlay and consumes the marker entry', () => {
    const base = { server: 's1', channel: 'c1' };
    const { history, guard } = setup(base);
    let dismissed = 0;
    guard.register('drawer', () => { dismissed += 1; });

    assert.equal(history.pushCalls(), 1, 'opening pushes exactly one marker');
    assert.equal(history.state.server, 's1', 'marker preserves routing state');
    assert.equal(history.state.channel, 'c1');
    assert.notEqual(history.state[MARKER], undefined, 'marker is tagged');

    const backEvent = { state: history.moveBack() };
    assert.equal(guard.handlePop(backEvent), true, 'Back is consumed by the overlay');
    assert.equal(dismissed, 1, 'the overlay was dismissed');
    assert.equal(guard.has(), false, 'the overlay registry is empty');
    assert.equal(history.backCalls(), 0, 'Back itself must not trigger another back()');
});

test('closing through the UI pops the marker so history does not grow', () => {
    const { history, guard } = setup();
    let dismissed = 0;
    guard.register('drawer', () => { dismissed += 1; });
    guard.unregister('drawer');

    assert.equal(history.backCalls(), 1, 'UI close removes the marker entry');
    const cleanupEvent = { state: history.state };
    assert.equal(guard.handlePop(cleanupEvent), true, 'the cleanup pop is consumed');
    assert.equal(dismissed, 0, 'a UI close must not run the dismiss callback twice');
});

test('a navigation pushed above the marker is not undone by closing', () => {
    const { history, guard } = setup();
    guard.register('drawer', () => {});
    history.pushState({ server: 's2', channel: 'c2' });

    guard.unregister('drawer');
    assert.equal(history.backCalls(), 0, 'closing must not pop the navigation entry');

    const ontoMarker = { state: history.moveBack() };
    assert.equal(guard.handlePop(ontoMarker), true, 'landing on the marker is consumed');
    assert.equal(history.backCalls(), 1, 'the stale marker is skipped with one more back()');

    const ontoBase = { state: history.moveBack() };
    assert.equal(guard.handlePop(ontoBase), true, 'the skipped pop is consumed as well');
});

test('reopening while a back() is pending pushes a fresh marker afterwards', () => {
    const { history, guard } = setup();
    guard.register('drawer', () => {});
    guard.unregister('drawer');
    assert.equal(history.backCalls(), 1);

    guard.register('drawer', () => {});
    assert.equal(history.pushCalls(), 1, 'no push while the pending back could pop it');

    assert.equal(guard.handlePop({ state: history.state }), true);
    assert.equal(history.pushCalls(), 2, 'the reopened overlay gets a new marker');
});

test('several overlays share one marker and the last close pops it', () => {
    const { history, guard } = setup();
    guard.register('sidebar', () => {});
    guard.register('sheet', () => {});
    assert.equal(history.pushCalls(), 1, 'a second overlay reuses the marker');

    guard.unregister('sidebar');
    assert.equal(history.backCalls(), 0, 'one overlay is still open');

    guard.unregister('sheet');
    assert.equal(history.backCalls(), 1, 'closing the last overlay pops the marker');
});

test('the same popstate event is consumed once regardless of listener order', () => {
    const { history, guard } = setup();
    guard.register('drawer', () => {});
    const event = { state: history.moveBack() };

    assert.equal(guard.handlePop(event), true, 'first listener handles it');
    assert.equal(guard.handlePop(event), true, 'second listener sees it as consumed');
});

test('ordinary navigation is left alone when no overlay is open', () => {
    const { guard } = setup();
    assert.equal(guard.handlePop({ state: { server: 's1' } }), false);
});
