/**
 * Throwing subscribe/unsubscribe cleanup paths for the artifact realtime
 * fabric (opcodes 60/61) and the PlexiSum workspace hub.
 *
 * SumRealtime's own subscribe/unsubscribe guards are pinned in
 * suite-sum-realtime-resubscribe.test.mjs. The remaining callers used the
 * WS manager unguarded: a throwing send (socket closing mid-send) or a
 * throwing `window.WebSocketManager` accessor aborted editor opens
 * mid-sequence (timers/snapshot requests never ran) and, worse, aborted
 * close/teardown before the local `subscribed` flag cleared — leaking
 * the view, timers, peers and panel state that teardown was about to
 * release. Every site now warn-and-continues like SumRealtime:
 * `subscribed` flips only on a landed subscribe, and the flag clear on
 * close always runs.
 *
 * Whiteboard (factory) and the PlexiSum workspace (installRealtime) are
 * driven behaviorally with a throwing WS manager; the three IIFE editors
 * (artifact-editor, plexiscribe, plexiscript) have no factory harness, so
 * their sites are pinned structurally (try placement + flag ordering).
 * Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.requestAnimationFrame = () => 0;
window.showToast = () => {};

const { createOpenClose } = await import('../../src/js/whiteboard/open-close.js');
const { installRealtime } = await import('../../src/js/suite/apps/plexisum/workspace/realtime.js');
const { SumRealtime } = await import('../../src/js/suite/shared/sum-realtime.js');

function captureWarns() {
    const warns = [];
    const original = console.warn;
    console.warn = (...args) => { warns.push(args); };
    return { warns, restore: () => { console.warn = original; } };
}

// ── whiteboard (behavioral, via the createOpenClose factory) ────────────────

function whiteboardHarness(overrides = {}) {
    document.body.innerHTML = '<div id="wb"></div>';
    const calls = [];
    const record = (name) => () => { calls.push(name); };
    const ctx = {
        MODAL_ID: 'wb',
        // Production state initializes subscribed:false (whiteboard.js).
        state: { subscribed: false },
        TOOLS: [],
        $: (id) => document.getElementById(id),
        canEdit: () => true,
        ensureModal: record('ensureModal'),
        beginStroke: record('beginStroke'),
        resizeCanvasToDisplay: record('resizeCanvasToDisplay'),
        ensureStageResizeObserver: record('ensureStageResizeObserver'),
        loadBoardFromPayload: record('loadBoardFromPayload'),
        renderCursors: record('renderCursors'),
        updateUndoButtons: record('updateUndoButtons'),
        updateToolButtons: record('updateToolButtons'),
        startSnapshotTimer: record('startSnapshotTimer'),
        startCursorReaper: record('startCursorReaper'),
        announcePresence: record('announcePresence'),
        persistSnapshot: record('persistSnapshot'),
        leavePresence: record('leavePresence'),
        closeTemplates: record('closeTemplates'),
        stopStageResizeObserver: record('stopStageResizeObserver'),
        renderMinimap: record('renderMinimap'),
        updateZoomLabel: record('updateZoomLabel'),
        ...overrides,
    };
    // All remaining delegates are only invoked from event handlers.
    for (const name of [
        'exportWhiteboardPNG', 'exportWhiteboardJPEG', 'exportWhiteboardPDF',
        'exportWhiteboardSVG', 'loadPlexiboardFile', 'zoomAt', 'resetView',
        'onWheel', 'extendStroke', 'scheduleStrokeMove', 'endStroke',
        'undo', 'redo', 'clearSelection', 'toggleTemplates', 'selectTool',
        'groupSelection', 'ungroupSelection', 'alignSelection',
        'distributeSelection', 'bringToFront', 'sendToBack',
        'duplicateSelection', 'insertImageFromFile', 'minimapPointer',
        'scheduleMinimapDrag', 'toggleMinimap', 'wireMinimapKeyboard',
        'onKeyup', 'onKeydown', 'onCanvasDblClick',
    ]) {
        if (!(name in ctx)) ctx[name] = record(name);
    }
    return { ctx, calls, api: createOpenClose(ctx) };
}

const ARTIFACT = { id: 7, artifact_type: 'whiteboard', payload: { color: '#abcdef' } };

test('whiteboard open survives a throwing subscribeArtifact and still runs the rest of the open', () => {
    const { ctx, calls, api } = whiteboardHarness();
    const sentOps = [];
    window.WebSocketManager = {
        subscribeArtifact: () => { throw new Error('socket closing'); },
        sendArtifactOp: (id, op) => { sentOps.push(op); },
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, false,
            'a subscribe that never landed must not set the flag');
        assert.deepEqual(sentOps, ['snapshot_request'],
            'the snapshot request after the subscribe still runs');
        for (const name of ['startSnapshotTimer', 'startCursorReaper', 'announcePresence']) {
            assert.equal(calls.includes(name), true, `${name} still runs after the failed subscribe`);
        }
        assert.equal(warns.length, 1);
        assert.match(String(warns[0][0]), /subscribeArtifact failed/);
    } finally {
        restore();
        window.WebSocketManager = undefined;
    }
});

test('whiteboard open survives a throwing subscribeArtifact accessor', () => {
    const { ctx, calls, api } = whiteboardHarness();
    window.WebSocketManager = { sendArtifactOp: () => {} };
    Object.defineProperty(window.WebSocketManager, 'subscribeArtifact', {
        configurable: true,
        get() { throw new Error('accessor boom'); },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, false);
        assert.equal(calls.includes('startSnapshotTimer'), true,
            'timers still start when the capability check itself throws');
        assert.equal(warns.length, 1);
    } finally {
        restore();
        delete window.WebSocketManager.subscribeArtifact;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard standalone open survives a throwing subscribeArtifact', () => {
    const { ctx, calls, api } = whiteboardHarness();
    window.__STANDALONE__ = true;
    window.WebSocketManager = {
        subscribeArtifact: () => { throw 'standalone socket gone'; },
        sendArtifactOp: () => {},
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, false);
        assert.equal(calls.includes('startSnapshotTimer'), true,
            'standalone timers still start after the failed subscribe');
        assert.equal(warns.length, 1);
        assert.equal(warns[0][1], 'standalone socket gone');
    } finally {
        restore();
        delete window.__STANDALONE__;
        window.WebSocketManager = undefined;
    }
});

function closedWhiteboardHarness() {
    const { ctx, calls, api } = whiteboardHarness();
    Object.assign(ctx.state, {
        closed: false,
        subscribed: true,
        artifactId: 7,
        peers: new Map([['peer-1', {}]]),
        overlay: null,
        overlayCtx: null,
        snapshotTimer: null,
        cursorTimer: null,
    });
    window.ArtifactPanel = { closePanel: () => { calls.push('closePanel'); } };
    return { ctx, calls, api };
}

test('whiteboard close completes teardown when unsubscribeArtifact throws', () => {
    const { ctx, calls, api } = closedWhiteboardHarness();
    window.WebSocketManager = {
        unsubscribeArtifact: () => { throw new Error('unsubscribe send failed'); },
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.equal(ctx.state.subscribed, false, 'flag cleared despite the throw');
        assert.equal(ctx.state.closed, true, 'close still marks the board closed');
        assert.equal(ctx.state.artifactId, null);
        assert.equal(ctx.state.peers.size, 0, 'peers cleared');
        assert.equal(calls.includes('stopStageResizeObserver'), true,
            'resize observer still stopped');
        assert.equal(calls.includes('closePanel'), true, 'panel still closed');
        assert.equal(warns.length, 1);
        assert.match(String(warns[0][0]), /unsubscribeArtifact failed/);
    } finally {
        restore();
        delete window.ArtifactPanel;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard close completes teardown when the unsubscribe accessor throws', () => {
    const { ctx, calls, api } = closedWhiteboardHarness();
    window.WebSocketManager = {};
    Object.defineProperty(window.WebSocketManager, 'unsubscribeArtifact', {
        configurable: true,
        get() { throw new Error('accessor boom'); },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.equal(ctx.state.subscribed, false);
        assert.equal(ctx.state.closed, true);
        assert.equal(ctx.state.artifactId, null);
        assert.equal(calls.includes('closePanel'), true);
        assert.equal(warns.length, 1);
    } finally {
        restore();
        delete window.ArtifactPanel;
        delete window.WebSocketManager.unsubscribeArtifact;
        window.WebSocketManager = undefined;
    }
});

// ── PlexiSum workspace realtime (behavioral via installRealtime) ───────────

function sumHarness() {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    const toolbar = document.createElement('div');
    const statusBar = document.createElement('div');
    const gridHost = document.createElement('div');
    root.append(toolbar, statusBar, gridHost);
    document.body.appendChild(root);
    const state = {
        workbookId: 'wb-throw',
        presence: [],
        cells: new Map(),
        selectedRow: 0,
        selectedColumn: 0,
        revision: 3,
    };
    const calls = [];
    const api = {
        unmountUniver: () => { calls.push('unmountUniver'); },
        disposeShortcuts: () => { calls.push('disposeShortcuts'); },
    };
    window.WebSocketManager = { isConnected: () => true };
    installRealtime({ state, root, toolbar, api, gridHost, statusBar, statusEl: statusBar });
    // installShortcuts installs its own disposeShortcuts on api; wrap it so
    // the stop path's call is observable as a scalar.
    const installedDispose = api.disposeShortcuts;
    api.disposeShortcuts = () => { calls.push('disposeShortcuts'); installedDispose?.(); };
    const live = { on: [], off: [] };
    window.LiveUpdate = {
        on: (event) => { live.on.push(event); },
        off: (event) => { live.off.push(event); },
    };
    return { state, api, root, calls, live };
}

test('workspace start/stop survive throwing SumRealtime subscribe/unsubscribe', () => {
    const { state, api, root, calls, live } = sumHarness();
    const originalSubscribe = SumRealtime.subscribe;
    const originalUnsubscribe = SumRealtime.unsubscribe;
    api.refreshPresence = () => {}; // no REST in this harness
    const { warns, restore } = captureWarns();
    try {
        SumRealtime.subscribe = () => { throw new Error('hub subscribe boom'); };
        assert.doesNotThrow(() => api.startRealtimeSync());
        assert.ok(state.presenceTimer, 'presence timer installed despite the throwing subscribe');
        assert.ok(state.syncTimer, 'poll timer installed despite the throwing subscribe');
        assert.deepEqual(live.on, ['WORKBOOK_UPDATE'], 'LiveUpdate listener still registered');

        SumRealtime.subscribe = originalSubscribe;
        SumRealtime.unsubscribe = () => { throw new Error('hub unsubscribe boom'); };
        assert.doesNotThrow(() => api.stopRealtimeSync());
        assert.equal(state.disposed, true);
        assert.deepEqual(live.off, ['WORKBOOK_UPDATE'],
            'LiveUpdate listener released despite the throwing unsubscribe');
        assert.equal(calls.includes('disposeShortcuts'), true, 'shortcuts disposed');
        assert.equal(calls.includes('unmountUniver'), true,
            'Univer still unmounted — teardown reached the end');
        assert.equal(root.querySelector('.plexisum-stats-strip'), null,
            'stats strip removed by teardown');
        assert.equal(warns.length, 2, 'both hub failures warned, neither aborted');
    } finally {
        SumRealtime.subscribe = originalSubscribe;
        SumRealtime.unsubscribe = originalUnsubscribe;
        restore();
        try { api.stopRealtimeSync(); } catch { /* harness cleanup only */ }
        delete window.LiveUpdate;
        window.WebSocketManager = undefined;
    }
});

// ── SumRealtime unsubscribe accessor gap (hub-level, complements 684) ──────

for (const mood of ['method-accessor', 'manager-accessor']) {
    test(`SumRealtime.unsubscribe still removes the subscription when the ${mood} throws`, () => {
        window.WebSocketManager = {
            subscribeSumWorkbook: () => {},
            unsubscribeSumWorkbook: () => {},
        };
        const { warns, restore } = captureWarns();
        try {
            SumRealtime.subscribe('wb-unsub-accessor', { baseRevision: 2 });
            assert.equal(SumRealtime.has('wb-unsub-accessor'), true);
            const boom = new Error(`${mood} boom`);
            if (mood === 'method-accessor') {
                Object.defineProperty(window.WebSocketManager, 'unsubscribeSumWorkbook', {
                    configurable: true,
                    get() { throw boom; },
                });
            } else {
                Object.defineProperty(window, 'WebSocketManager', {
                    configurable: true,
                    get() { throw boom; },
                });
            }
            assert.doesNotThrow(() => SumRealtime.unsubscribe('wb-unsub-accessor'));
            assert.equal(SumRealtime.has('wb-unsub-accessor'), false,
                'local subscription removed despite the throwing accessor');
            assert.equal(warns.length, 1);
            assert.equal(warns[0][1], boom);
        } finally {
            restore();
            delete window.WebSocketManager;
            window.WebSocketManager = { unsubscribeSumWorkbook: () => {} };
            SumRealtime.unsubscribe('wb-unsub-accessor');
            window.WebSocketManager = undefined;
        }
    });
}

// ── IIFE editors (structural pins; no factory harness exists) ──────────────

function src(rel) {
    return readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

function assertGuardedSites(text, { subscribeCount, label }) {
    const subCalls = [...text.matchAll(/window\.WebSocketManager\.subscribeArtifact\(/g)];
    assert.equal(subCalls.length, subscribeCount, `${label}: subscribe call sites`);
    for (const m of subCalls) {
        const before = text.slice(Math.max(0, m.index - 500), m.index);
        const after = text.slice(m.index, m.index + 500);
        assert.match(before, /try\s*\{[\s\S]*$/,
            `${label}: capability check + send wrapped in try`);
        const flagAt = after.indexOf('state.subscribed = true');
        const catchAt = after.indexOf('catch');
        assert.ok(flagAt !== -1 && catchAt !== -1 && flagAt < catchAt,
            `${label}: subscribed flips inside try, only on a landed subscribe`);
    }
    const unsubCalls = [...text.matchAll(/window\.WebSocketManager\.unsubscribeArtifact\(/g)];
    assert.equal(unsubCalls.length, 1, `${label}: unsubscribe call sites`);
    for (const m of unsubCalls) {
        const before = text.slice(Math.max(0, m.index - 500), m.index);
        const after = text.slice(m.index, m.index + 600);
        assert.match(before, /try\s*\{[\s\S]*$/,
            `${label}: unsubscribe send wrapped in try`);
        const catchAt = after.indexOf('} catch');
        const flagAt = after.indexOf('state.subscribed = false');
        assert.ok(catchAt !== -1 && flagAt !== -1 && flagAt > catchAt,
            `${label}: flag clear sits after the catch so teardown always runs it`);
    }
}

test('artifact-editor guards subscribe/teardown against throwing WS sends', () => {
    const text = src('src/js/artifact-editor.js');
    assertGuardedSites(text, { subscribeCount: 1, label: 'artifact-editor' });
    assert.equal((text.match(/\] subscribeArtifact failed/g) || []).length, 1);
    assert.equal((text.match(/\] unsubscribeArtifact failed/g) || []).length, 1);
});

test('plexiscribe guards subscribe/teardown against throwing WS sends', () => {
    const text = src('src/js/plexiscribe.js');
    assertGuardedSites(text, { subscribeCount: 1, label: 'plexiscribe' });
    assert.equal((text.match(/\] subscribeArtifact failed/g) || []).length, 1);
    assert.equal((text.match(/\] unsubscribeArtifact failed/g) || []).length, 1);
});

test('plexiscript guards both subscribe sites and teardown against throwing WS sends', () => {
    const text = src('src/js/plexiscript.js');
    assertGuardedSites(text, { subscribeCount: 2, label: 'plexiscript' });
    assert.equal((text.match(/\] subscribeArtifact failed/g) || []).length, 2);
    assert.equal((text.match(/\] unsubscribeArtifact failed/g) || []).length, 1);
});
