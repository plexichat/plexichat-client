/**
 * Fresh-session Sum resubscribe coverage at the dispatch layer.
 *
 * websocket-resume-dedupe-resubscribe.dom.test.mjs pins the ingress dedup
 * exemption: a RESUMED frame (clean, buffered, below-floor, unsequenced)
 * reaches its handler exactly once. These tests pin the other half of the
 * contract in websocket-dispatch.js: READY (fresh IDENTIFY session) and
 * RESUMED both re-pin Sum subscriptions, in the right order, even for
 * malformed READY payloads — and ordinary data events never do.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentUser: null, currentUserStatus: null };
let updateUserPanelCalls = 0;
globalThis.updateUserPanel = () => { updateUserPanelCalls += 1; };

const { handleGatewayDispatch } = await import('../../src/js/websocket-dispatch.js');

function resetManager() {
    updateUserPanelCalls = 0;
    globalThis.AppState = { currentUser: null, currentUserStatus: null };
    globalThis.localStorage = window.localStorage;
    window.SumRealtime = undefined;
    window.LiveUpdate = undefined;
    return { sessionId: 'stale-session' };
}

function installSumRecorder(manager) {
    const seenSessions = [];
    window.SumRealtime = {
        resubscribeAll: () => {
            seenSessions.push(manager.sessionId);
        },
    };
    return seenSessions;
}

test('READY adopts the new session id before resubscribing Sum workbooks', () => {
    const manager = resetManager();
    const seenSessions = installSumRecorder(manager);

    handleGatewayDispatch(manager, 'READY', {
        session_id: 'fresh-session',
        user: { id: 'u1' },
    });

    assert.equal(manager.sessionId, 'fresh-session');
    assert.deepEqual(seenSessions, ['fresh-session'],
        'resubscribe must observe the new session, not the stale one');
    assert.equal(updateUserPanelCalls, 1);
    assert.equal(globalThis.AppState.currentUser?.id, 'u1');
});

test('READY without user or session_id still resubscribes and does not throw', () => {
    const manager = resetManager();
    const seenSessions = installSumRecorder(manager);

    assert.doesNotThrow(() => handleGatewayDispatch(manager, 'READY', {}));
    assert.equal(seenSessions.length, 1, 'a bare READY is still a fresh-session boundary');
    assert.equal(manager.sessionId, undefined);
    assert.equal(updateUserPanelCalls, 0, 'no user payload means no user-panel refresh');
});

test('READY survives a throwing localStorage read and still resubscribes', () => {
    const manager = resetManager();
    const seenSessions = installSumRecorder(manager);
    globalThis.localStorage = {
        getItem: () => { throw new Error('storage refused'); },
    };

    assert.doesNotThrow(() => handleGatewayDispatch(manager, 'READY', { session_id: 's2' }));
    assert.equal(seenSessions.length, 1);
    assert.equal(globalThis.AppState.currentUserStatus, 'online',
        'the localStorage failure must fall back to the online default');
});

test('a second READY (re-identify) resubscribes again', () => {
    const manager = resetManager();
    const seenSessions = installSumRecorder(manager);

    handleGatewayDispatch(manager, 'READY', { session_id: 's1' });
    handleGatewayDispatch(manager, 'READY', { session_id: 's2' });

    assert.deepEqual(seenSessions, ['s1', 's2']);
});

test('READY and RESUMED tolerate an absent or shapeless SumRealtime', () => {
    for (const shapeless of [undefined, {}, { resubscribeAll: 'not-a-function' }]) {
        const manager = resetManager();
        window.SumRealtime = shapeless;
        assert.doesNotThrow(() => handleGatewayDispatch(manager, 'READY', { session_id: 'sx' }));
        assert.doesNotThrow(() => handleGatewayDispatch(manager, 'RESUMED', {}));
        assert.equal(manager.sessionId, 'sx', 'READY still adopts its session id');
    }
});

test('RESUMED resubscribes exactly once at the dispatch layer', () => {
    const manager = resetManager();
    const seenSessions = installSumRecorder(manager);

    handleGatewayDispatch(manager, 'RESUMED', {});
    assert.deepEqual(seenSessions, ['stale-session'],
        'RESUMED keeps the resumed session id when re-pinning');
});

test('ordinary data events never resubscribe', () => {
    const manager = resetManager();
    const seenSessions = installSumRecorder(manager);
    const live = [];
    window.LiveUpdate = {
        handleGateway: (eventType) => live.push(eventType),
    };

    handleGatewayDispatch(manager, 'WORKBOOK_UPDATE', { workbook_id: 'wb-1' });

    assert.deepEqual(live, ['WORKBOOK_UPDATE']);
    assert.equal(seenSessions.length, 0);
});
