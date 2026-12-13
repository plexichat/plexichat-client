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
 * Whiteboard (factory), the PlexiSum workspace (installRealtime) and the
 * three IIFE editors (artifact-editor, plexiscribe, plexiscript) are
 * driven behaviorally with a throwing WS manager; the IIFE sites are
 * additionally pinned structurally (try placement + flag ordering).
 * Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.requestAnimationFrame = () => 0;
window.showToast = () => {};

const { createOpenClose } = await import('../../src/js/whiteboard/open-close.js');
const { createCollab } = await import('../../src/js/whiteboard/collab.js');
const { installRealtime } = await import('../../src/js/suite/apps/plexisum/workspace/realtime.js');
const { SumRealtime } = await import('../../src/js/suite/shared/sum-realtime.js');

// The three IIFE editors are driven behaviorally at the end of this file.
// Their open paths read bare DOM globals (CodeMirror's MutationObserver,
// the plexiscribe toolbar's Node, ...) at open time, so mirror the
// happy-dom window's onto globalThis before importing them. `navigator`
// is getter-only in Node 24 and is skipped.
for (const key of [
    'Node', 'MutationObserver', 'HTMLElement', 'Element', 'Event',
    'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'InputEvent',
    'FocusEvent', 'PointerEvent', 'getComputedStyle',
    'ResizeObserver', 'IntersectionObserver', 'DOMParser', 'XMLSerializer',
    'Text', 'Comment', 'DocumentFragment', 'SVGElement', 'Range',
    'Selection', 'Image', 'CSS',
]) {
    try {
        if (!(key in globalThis) && window[key] !== undefined) {
            globalThis[key] = window[key];
        }
    } catch { /* mirror is best-effort; opens below fail loudly if missing */ }
}
const { ArtifactEditor } = await import('../../src/js/artifact-editor.js');
await import('../../src/js/plexiscribe.js'); // no named export; registers window.PlexiscribeManager
const { PlexiscriptManager } = await import('../../src/js/plexiscript.js');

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

test('whiteboard standalone successful subscribe flips the flag once and close unsubscribes exactly once', () => {
    const { ctx, calls, api } = whiteboardHarness();
    window.__STANDALONE__ = true;
    window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
    const subs = [];
    const unsubs = [];
    const sentOps = [];
    window.WebSocketManager = {
        subscribeArtifact: (id) => { subs.push(id); },
        unsubscribeArtifact: (id) => { unsubs.push(id); },
        sendArtifactOp: (id, op) => { sentOps.push(op); },
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, true, 'a landed standalone subscribe sets the flag');
        assert.deepEqual(subs, [7]);
        assert.deepEqual(sentOps, ['snapshot_request']);
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.equal(ctx.state.subscribed, false);
        assert.equal(ctx.state.closed, true);
        assert.deepEqual(unsubs, [7], 'close unsubscribes the landed standalone id once');
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(unsubs, [7], 'a second close does not unsubscribe again');
        assert.equal(calls.includes('stopStageResizeObserver'), true);
        assert.equal(warns.length, 0);
    } finally {
        restore();
        delete window.__STANDALONE__;
        delete window.ArtifactPanel;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard standalone open survives a throwing subscribeArtifact accessor', () => {
    const { ctx, calls, api } = whiteboardHarness();
    window.__STANDALONE__ = true;
    window.WebSocketManager = { sendArtifactOp: () => {} };
    const boom = new Error('standalone accessor boom');
    Object.defineProperty(window.WebSocketManager, 'subscribeArtifact', {
        configurable: true,
        get() { throw boom; },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, false);
        assert.equal(calls.includes('startSnapshotTimer'), true,
            'standalone timers still start when the capability check itself throws');
        assert.equal(warns.length, 1);
        assert.match(String(warns[0][0]), /\[Whiteboard\] subscribeArtifact failed/);
        assert.equal(warns[0][1], boom);
        const unsubs = [];
        delete window.WebSocketManager.subscribeArtifact;
        window.WebSocketManager.unsubscribeArtifact = (id) => { unsubs.push(id); };
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
        assert.equal(ctx.state.closed, true, 'teardown still completes');
        assert.equal(warns.length, 1, 'only the open-time failure warned');
    } finally {
        restore();
        delete window.__STANDALONE__;
        delete window.WebSocketManager.subscribeArtifact;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard standalone open runs without a subscribing WS manager (absent manager and missing method)', () => {
    for (const mood of ['absent-manager', 'missing-method']) {
        const { ctx, calls, api } = whiteboardHarness();
        window.__STANDALONE__ = true;
        const sentOps = [];
        if (mood === 'absent-manager') {
            window.WebSocketManager = undefined;
        } else {
            window.WebSocketManager = { sendArtifactOp: (id, op) => { sentOps.push(op); } };
        }
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}), mood);
            assert.equal(ctx.state.subscribed, false, `${mood}: flag stays false`);
            assert.equal(calls.includes('startSnapshotTimer'), true, `${mood}: timers still start`);
            assert.equal(warns.length, 0, `${mood}: a plain capability miss is not a warning`);
            if (mood === 'missing-method') {
                assert.deepEqual(sentOps, ['snapshot_request'],
                    'snapshot request still runs when only subscribe is missing');
            }
            assert.doesNotThrow(() => api.closeWhiteboard(), mood);
            assert.equal(ctx.state.closed, true, `${mood}: teardown completes`);
            assert.equal(warns.length, 0, `${mood}: close after a missed subscribe does not warn`);
        } finally {
            restore();
            delete window.__STANDALONE__;
            window.WebSocketManager = undefined;
        }
    }
});

for (const mood of ['open', 'standalone']) {
    test(`whiteboard ${mood} open survives a throwing window.WebSocketManager accessor at subscribe`, () => {
        const { ctx, calls, api } = whiteboardHarness();
        if (mood === 'standalone') window.__STANDALONE__ = true;
        const boom = new Error('window accessor boom at subscribe');
        Object.defineProperty(window, 'WebSocketManager', {
            configurable: true,
            get() { throw boom; },
        });
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
            assert.equal(ctx.state.subscribed, false, 'the throwing accessor must not set the flag');
            assert.equal(calls.includes('startSnapshotTimer'), true,
                'timers still start: the snapshot send must not re-read the throwing accessor');
            assert.equal(warns.length, 2, 'subscribe and snapshot-send hazards both warn-and-continue');
            assert.match(String(warns[0][0]), /\[Whiteboard\] subscribeArtifact failed/);
            assert.equal(warns[0][1], boom);
            assert.match(String(warns[1][0]), /\[Whiteboard\] sendArtifactOp failed/);
            assert.equal(warns[1][1], boom);
        } finally {
            restore();
            delete window.__STANDALONE__;
            delete window.WebSocketManager;
            window.WebSocketManager = undefined;
        }
    });
}

// The snapshot_request send sits in its own try after the subscribe try
// (57abc16d): a hazard there must warn-and-continue without rolling back
// a landed subscribe, so close still unsubscribes exactly once. The
// window-accessor-at-subscribe tests above only observe the send failing
// together with the subscribe; these pin the send failing on its own —
// as a throwing send, a throwing sendArtifactOp accessor, a window
// accessor that turns hostile between the two reads, or a plain missing
// send method — at both the main and standalone open sites.

for (const mood of ['open', 'standalone']) {
    test(`whiteboard ${mood} open survives a throwing sendArtifactOp send and keeps the landed subscription`, () => {
        const { ctx, calls, api } = whiteboardHarness();
        if (mood === 'standalone') window.__STANDALONE__ = true;
        window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
        const boom = new Error('snapshot send failed');
        const subs = [];
        const unsubs = [];
        const sendAttempts = [];
        window.WebSocketManager = {
            subscribeArtifact: (id) => { subs.push(id); },
            unsubscribeArtifact: (id) => { unsubs.push(id); },
            sendArtifactOp: (id, op, payload) => { sendAttempts.push([id, op, payload]); throw boom; },
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
            assert.deepEqual(subs, [7], 'the subscribe landed before the snapshot send');
            assert.equal(ctx.state.subscribed, true,
                'a failed snapshot send must not roll back the landed subscription');
            assert.deepEqual(sendAttempts, [[7, 'snapshot_request', {}]],
                'the snapshot request was attempted exactly once');
            for (const name of ['startSnapshotTimer', 'startCursorReaper', 'announcePresence']) {
                assert.equal(calls.includes(name), true, `${name} still runs after the failed snapshot send`);
            }
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
            assert.equal(warns[0][1], boom);
            assert.doesNotThrow(() => api.closeWhiteboard());
            assert.deepEqual(unsubs, [7], 'close unsubscribes the landed subscription exactly once');
            assert.equal(ctx.state.subscribed, false);
            assert.equal(ctx.state.closed, true);
            assert.doesNotThrow(() => api.closeWhiteboard());
            assert.deepEqual(unsubs, [7], 'a second close does not unsubscribe again');
            assert.equal(warns.length, 1, 'only the snapshot-send failure warned');
        } finally {
            restore();
            delete window.__STANDALONE__;
            delete window.ArtifactPanel;
            window.WebSocketManager = undefined;
        }
    });

    test(`whiteboard ${mood} open survives a throwing sendArtifactOp accessor and keeps the landed subscription`, () => {
        const { ctx, calls, api } = whiteboardHarness();
        if (mood === 'standalone') window.__STANDALONE__ = true;
        window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
        const boom = new Error('send accessor boom');
        const subs = [];
        const unsubs = [];
        window.WebSocketManager = {
            subscribeArtifact: (id) => { subs.push(id); },
            unsubscribeArtifact: (id) => { unsubs.push(id); },
        };
        Object.defineProperty(window.WebSocketManager, 'sendArtifactOp', {
            configurable: true,
            get() { throw boom; },
        });
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
            assert.deepEqual(subs, [7], 'the subscribe landed before the snapshot capability check');
            assert.equal(ctx.state.subscribed, true,
                'the throwing send accessor must not roll back the landed subscription');
            assert.equal(calls.includes('startSnapshotTimer'), true,
                'timers still start when the snapshot capability check itself throws');
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
            assert.equal(warns[0][1], boom);
            assert.doesNotThrow(() => api.closeWhiteboard());
            assert.deepEqual(unsubs, [7], 'close unsubscribes the landed subscription exactly once');
            assert.equal(ctx.state.subscribed, false);
            assert.equal(ctx.state.closed, true);
            assert.equal(warns.length, 1, 'only the snapshot-send hazard warned');
        } finally {
            restore();
            try { delete window.WebSocketManager.sendArtifactOp; } catch { /* manager already replaced */ }
            delete window.__STANDALONE__;
            delete window.ArtifactPanel;
            window.WebSocketManager = undefined;
        }
    });

    test(`whiteboard ${mood} open survives the window.WebSocketManager accessor turning hostile between subscribe and snapshot_request`, () => {
        const { ctx, calls, api } = whiteboardHarness();
        if (mood === 'standalone') window.__STANDALONE__ = true;
        window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
        const boom = new Error('window accessor hostile at snapshot_request');
        let hostile = false;
        const subs = [];
        const unsubs = [];
        const sendAttempts = [];
        const manager = {
            subscribeArtifact: (id) => { subs.push(id); hostile = true; },
            unsubscribeArtifact: (id) => { unsubs.push(id); },
            sendArtifactOp: (id, op) => { sendAttempts.push([id, op]); },
        };
        Object.defineProperty(window, 'WebSocketManager', {
            configurable: true,
            get() { if (hostile) throw boom; return manager; },
        });
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
            assert.deepEqual(subs, [7], 'the subscribe landed while the accessor still answered');
            assert.equal(ctx.state.subscribed, true,
                'the hostile re-read at snapshot_request must not roll back the landed subscription');
            assert.deepEqual(sendAttempts, [], 'the throwing accessor kept the snapshot send from running');
            assert.equal(calls.includes('startSnapshotTimer'), true,
                'timers still start after the hostile snapshot re-read');
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
            assert.equal(warns[0][1], boom);
            delete window.WebSocketManager;
            window.WebSocketManager = manager;
            assert.doesNotThrow(() => api.closeWhiteboard());
            assert.deepEqual(unsubs, [7], 'close unsubscribes the landed subscription exactly once');
            assert.equal(ctx.state.subscribed, false);
            assert.equal(ctx.state.closed, true);
            assert.equal(warns.length, 1, 'only the snapshot-send hazard warned');
        } finally {
            restore();
            try { delete window.WebSocketManager; } catch { /* accessor already replaced */ }
            delete window.__STANDALONE__;
            delete window.ArtifactPanel;
            window.WebSocketManager = undefined;
        }
    });

    test(`whiteboard ${mood} open runs without sendArtifactOp (missing send method is not a warning)`, () => {
        const { ctx, calls, api } = whiteboardHarness();
        if (mood === 'standalone') window.__STANDALONE__ = true;
        window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
        const subs = [];
        const unsubs = [];
        window.WebSocketManager = {
            subscribeArtifact: (id) => { subs.push(id); },
            unsubscribeArtifact: (id) => { unsubs.push(id); },
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
            assert.deepEqual(subs, [7]);
            assert.equal(ctx.state.subscribed, true, 'a landed subscribe sets the flag without a send method');
            assert.equal(calls.includes('startSnapshotTimer'), true, 'timers still start without a send method');
            assert.equal(warns.length, 0, 'a plain capability miss on the snapshot send is not a warning');
            assert.doesNotThrow(() => api.closeWhiteboard());
            assert.deepEqual(unsubs, [7], 'close unsubscribes the landed subscription exactly once');
            assert.equal(warns.length, 0);
        } finally {
            restore();
            delete window.__STANDALONE__;
            delete window.ArtifactPanel;
            window.WebSocketManager = undefined;
        }
    });
}

test('whiteboard standalone close completes teardown when the window.WebSocketManager accessor throws', () => {
    const { ctx, calls, api } = whiteboardHarness();
    window.__STANDALONE__ = true;
    window.ArtifactPanel = { openPanel: () => {}, closePanel: () => { calls.push('closePanel'); } };
    window.WebSocketManager = {
        subscribeArtifact: () => {},
        unsubscribeArtifact: () => {},
        sendArtifactOp: () => {},
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, true, 'the standalone subscribe landed');
        const boom = new Error('window accessor boom at close');
        Object.defineProperty(window, 'WebSocketManager', {
            configurable: true,
            get() { throw boom; },
        });
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.equal(ctx.state.subscribed, false, 'flag cleared despite the throwing accessor');
        assert.equal(ctx.state.closed, true, 'teardown still completes');
        assert.equal(ctx.state.artifactId, null);
        assert.equal(ctx.state.peers.size, 0, 'peers cleared');
        assert.equal(calls.includes('stopStageResizeObserver'), true, 'resize observer still stopped');
        assert.equal(calls.includes('closePanel'), true, 'panel still closed');
        assert.equal(warns.length, 1);
        assert.match(String(warns[0][0]), /\[Whiteboard\] unsubscribeArtifact failed/);
        assert.equal(warns[0][1], boom);
    } finally {
        restore();
        try { delete window.WebSocketManager; } catch { /* accessor already replaced */ }
        delete window.__STANDALONE__;
        delete window.ArtifactPanel;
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

test('whiteboard successful subscribe flips the flag once and close unsubscribes exactly once', () => {
    const { ctx, api } = whiteboardHarness();
    const subs = [];
    const unsubs = [];
    window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
    window.WebSocketManager = {
        subscribeArtifact: (id) => { subs.push(id); },
        unsubscribeArtifact: (id) => { unsubs.push(id); },
        sendArtifactOp: () => {},
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, true, 'a landed subscribe sets the flag');
        assert.deepEqual(subs, [7]);
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.equal(ctx.state.subscribed, false);
        assert.deepEqual(unsubs, [7], 'close unsubscribes the landed artifact id');
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(unsubs, [7], 'a second close does not unsubscribe again');
        assert.equal(warns.length, 0);
    } finally {
        restore();
        delete window.ArtifactPanel;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard close after a failed subscribe does not unsubscribe a subscription that never landed', () => {
    const { ctx, calls, api } = whiteboardHarness();
    const unsubs = [];
    window.ArtifactPanel = { openPanel: () => {}, closePanel: () => { calls.push('closePanel'); } };
    window.WebSocketManager = {
        subscribeArtifact: () => { throw new Error('socket closing at open'); },
        sendArtifactOp: () => {},
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(ctx.state.subscribed, false);
        window.WebSocketManager.unsubscribeArtifact = (id) => { unsubs.push(id); };
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
        assert.equal(ctx.state.subscribed, false);
        assert.equal(ctx.state.closed, true, 'teardown still completes');
        assert.equal(calls.includes('closePanel'), true);
        assert.equal(warns.length, 1, 'only the open-time subscribe failure warned');
    } finally {
        restore();
        delete window.ArtifactPanel;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard open runs without a subscribing WS manager (absent manager and missing method)', () => {
    for (const mood of ['absent-manager', 'missing-method']) {
        const { ctx, calls, api } = whiteboardHarness();
        const sentOps = [];
        if (mood === 'absent-manager') {
            window.WebSocketManager = undefined;
        } else {
            window.WebSocketManager = { sendArtifactOp: (id, op) => { sentOps.push(op); } };
        }
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}), mood);
            assert.equal(ctx.state.subscribed, false, `${mood}: flag stays false`);
            assert.equal(calls.includes('startSnapshotTimer'), true, `${mood}: timers still start`);
            assert.equal(warns.length, 0, `${mood}: a plain capability miss is not a warning`);
            if (mood === 'missing-method') {
                assert.deepEqual(sentOps, ['snapshot_request'],
                    'snapshot request still runs when only subscribe is missing');
            }
        } finally {
            restore();
            window.WebSocketManager = undefined;
        }
    }
});

test('whiteboard close when not subscribed never unsubscribes but still tears down', () => {
    const { ctx, calls, api } = closedWhiteboardHarness();
    ctx.state.subscribed = false;
    const unsubs = [];
    window.WebSocketManager = { unsubscribeArtifact: (id) => { unsubs.push(id); } };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(unsubs, []);
        assert.equal(ctx.state.closed, true);
        assert.equal(ctx.state.artifactId, null);
        assert.equal(calls.includes('closePanel'), true);
        assert.equal(calls.includes('stopStageResizeObserver'), true);
        assert.equal(warns.length, 0);
    } finally {
        restore();
        delete window.ArtifactPanel;
        window.WebSocketManager = undefined;
    }
});

test('whiteboard close clears the flag when the manager is absent or lacks unsubscribe', () => {
    for (const mood of ['absent-manager', 'missing-method']) {
        const { ctx, calls, api } = closedWhiteboardHarness();
        window.WebSocketManager = mood === 'absent-manager' ? undefined : {};
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.closeWhiteboard(), mood);
            assert.equal(ctx.state.subscribed, false, `${mood}: flag cleared`);
            assert.equal(ctx.state.closed, true, `${mood}: teardown completes`);
            assert.equal(ctx.state.artifactId, null);
            assert.equal(ctx.state.peers.size, 0, `${mood}: peers cleared`);
            assert.equal(calls.includes('closePanel'), true, `${mood}: panel closed`);
            assert.equal(warns.length, 0, `${mood}: a plain capability miss is not a warning`);
        } finally {
            restore();
            delete window.ArtifactPanel;
            window.WebSocketManager = undefined;
        }
    }
});

test('whiteboard close completes teardown when the window.WebSocketManager accessor throws', () => {
    const { ctx, calls, api } = closedWhiteboardHarness();
    const boom = new Error('window accessor boom');
    Object.defineProperty(window, 'WebSocketManager', {
        configurable: true,
        get() { throw boom; },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.equal(ctx.state.subscribed, false, 'flag cleared despite the throwing accessor');
        assert.equal(ctx.state.closed, true);
        assert.equal(ctx.state.artifactId, null);
        assert.equal(calls.includes('closePanel'), true);
        assert.equal(calls.includes('stopStageResizeObserver'), true);
        assert.equal(warns.length, 1);
        assert.equal(warns[0][1], boom);
        assert.match(String(warns[0][0]), /unsubscribeArtifact failed/);
    } finally {
        restore();
        delete window.ArtifactPanel;
        delete window.WebSocketManager;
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

test('workspace start/stop survive throwing SumRealtime accessors and still clear timers', () => {
    const { state, api, calls, live } = sumHarness();
    const originalSubscribe = SumRealtime.subscribe;
    const originalUnsubscribe = SumRealtime.unsubscribe;
    const restoreProp = (key, value) => {
        Object.defineProperty(SumRealtime, key, {
            configurable: true, writable: true, enumerable: true, value,
        });
    };
    api.refreshPresence = () => {}; // no REST in this harness
    const clearedTimers = [];
    const originalClearInterval = window.clearInterval;
    window.clearInterval = function (id) {
        clearedTimers.push(id);
        return originalClearInterval.call(window, id);
    };
    const { warns, restore } = captureWarns();
    try {
        const subBoom = new Error('subscribe accessor boom');
        Object.defineProperty(SumRealtime, 'subscribe', {
            configurable: true,
            get() { throw subBoom; },
        });
        assert.doesNotThrow(() => api.startRealtimeSync());
        assert.ok(state.presenceTimer, 'presence timer installed despite the throwing accessor');
        assert.ok(state.syncTimer, 'poll timer installed despite the throwing accessor');
        assert.deepEqual(live.on, ['WORKBOOK_UPDATE'], 'LiveUpdate listener still registered');
        assert.equal(warns.length, 1);
        assert.match(String(warns[0][0]), /SumRealtime\.subscribe failed/);
        assert.equal(warns[0][1], subBoom);
        const presenceTimer = state.presenceTimer;
        const syncTimer = state.syncTimer;
        restoreProp('subscribe', originalSubscribe);

        const unsubBoom = new Error('unsubscribe accessor boom');
        Object.defineProperty(SumRealtime, 'unsubscribe', {
            configurable: true,
            get() { throw unsubBoom; },
        });
        assert.doesNotThrow(() => api.stopRealtimeSync());
        assert.equal(state.disposed, true);
        assert.deepEqual(live.off, ['WORKBOOK_UPDATE'],
            'LiveUpdate listener released despite the throwing accessor');
        assert.equal(clearedTimers.includes(presenceTimer), true,
            'presence timer cleared despite the throwing accessor');
        assert.equal(clearedTimers.includes(syncTimer), true,
            'poll timer cleared despite the throwing accessor');
        assert.equal(calls.includes('disposeShortcuts'), true, 'shortcuts disposed');
        assert.equal(calls.includes('unmountUniver'), true,
            'Univer still unmounted — teardown reached the end');
        assert.equal(warns.length, 2);
        assert.match(String(warns[1][0]), /SumRealtime\.unsubscribe failed/);
        assert.equal(warns[1][1], unsubBoom);
    } finally {
        restoreProp('subscribe', originalSubscribe);
        restoreProp('unsubscribe', originalUnsubscribe);
        restore();
        window.clearInterval = originalClearInterval;
        try { api.stopRealtimeSync(); } catch { /* harness cleanup only */ }
        delete window.LiveUpdate;
        window.WebSocketManager = undefined;
    }
});

test('workspace start/stop run without hub methods (missing subscribe/unsubscribe)', () => {
    const { state, api, calls, live } = sumHarness();
    const originalSubscribe = SumRealtime.subscribe;
    const originalUnsubscribe = SumRealtime.unsubscribe;
    api.refreshPresence = () => {}; // no REST in this harness
    const { warns, restore } = captureWarns();
    try {
        SumRealtime.subscribe = undefined;
        assert.doesNotThrow(() => api.startRealtimeSync());
        assert.ok(state.presenceTimer, 'presence timer installed with no hub subscribe');
        assert.ok(state.syncTimer, 'poll timer installed with no hub subscribe');
        assert.deepEqual(live.on, ['WORKBOOK_UPDATE']);

        SumRealtime.unsubscribe = undefined;
        assert.doesNotThrow(() => api.stopRealtimeSync());
        assert.equal(state.disposed, true);
        assert.deepEqual(live.off, ['WORKBOOK_UPDATE']);
        assert.equal(calls.includes('unmountUniver'), true, 'teardown reached the end');
        assert.equal(warns.length, 0, 'a plain capability miss is not a warning');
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

// ── Structural extensions: capability inside the try + teardown continuation ──

const ARTIFACT_CALLERS = [
    { rel: 'src/js/artifact-editor.js', label: 'artifact-editor', warnLabel: 'ArtifactEditor', subs: 1 },
    { rel: 'src/js/plexiscribe.js', label: 'plexiscribe', warnLabel: 'Plexiscribe', subs: 1 },
    { rel: 'src/js/plexiscript.js', label: 'plexiscript', warnLabel: 'Plexiscript', subs: 2 },
    { rel: 'src/js/whiteboard/open-close.js', label: 'whiteboard', warnLabel: 'Whiteboard', subs: 2 },
];

function assertCapabilityInsideTry(text, method, label) {
    const calls = [...text.matchAll(new RegExp(`window\\.WebSocketManager\\.${method}\\(` , 'g'))];
    assert.ok(calls.length >= 1, `${label}: at least one ${method} call`);
    for (const m of calls) {
        const tryAt = text.lastIndexOf('try {', m.index);
        assert.ok(tryAt !== -1 && m.index - tryAt < 500,
            `${label}: ${method} sits in the nearest preceding try`);
        const segment = text.slice(tryAt, m.index);
        assert.equal(segment.includes(`typeof window.WebSocketManager.${method} === "function"`), true,
            `${label}: capability check for ${method} is inside the try`);
        assert.equal(segment.slice(segment.indexOf('{') + 1).includes('} catch'), false,
            `${label}: no catch intervenes between the try and the ${method} call`);
    }
}

test('every artifact caller keeps the subscribe/unsubscribe capability check inside its try', () => {
    for (const { rel, label, warnLabel, subs } of ARTIFACT_CALLERS) {
        const text = src(rel);
        assertCapabilityInsideTry(text, 'subscribeArtifact', label);
        assertCapabilityInsideTry(text, 'unsubscribeArtifact', label);
        const subWarn = new RegExp(`\\[${warnLabel}\\] subscribeArtifact failed`, 'g');
        const unsubWarn = new RegExp(`\\[${warnLabel}\\] unsubscribeArtifact failed`, 'g');
        assert.equal((text.match(subWarn) || []).length, subs,
            `${label}: one labelled warn per subscribe site`);
        assert.equal((text.match(unsubWarn) || []).length, 1,
            `${label}: one labelled warn for the unsubscribe site`);
    }
});

test('artifact subscriber inventory across src/js is exactly the guarded callers', () => {
    const root = new URL('../../src/js/', import.meta.url);
    const files = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.js')) files.push(full);
        }
    };
    walk(root);
    const subFiles = [];
    const unsubFiles = [];
    let subTotal = 0;
    let unsubTotal = 0;
    for (const file of files) {
        const text = readFileSync(file, 'utf8');
        const subs = (text.match(/window\.WebSocketManager\.subscribeArtifact\(/g) || []).length;
        const unsubs = (text.match(/window\.WebSocketManager\.unsubscribeArtifact\(/g) || []).length;
        const rel = decodeURIComponent(file.pathname).split('/src/js/')[1];
        if (subs > 0) { subFiles.push(`${rel}:${subs}`); subTotal += subs; }
        if (unsubs > 0) { unsubFiles.push(`${rel}:${unsubs}`); unsubTotal += unsubs; }
    }
    subFiles.sort();
    unsubFiles.sort();
    assert.deepEqual(subFiles, [
        'artifact-editor.js:1',
        'plexiscribe.js:1',
        'plexiscript.js:2',
        'whiteboard/open-close.js:2',
    ], 'no new unguarded subscribeArtifact caller may appear outside the pinned set');
    assert.deepEqual(unsubFiles, [
        'artifact-editor.js:1',
        'plexiscribe.js:1',
        'plexiscript.js:1',
        'whiteboard/open-close.js:1',
    ], 'no new unguarded unsubscribeArtifact caller may appear outside the pinned set');
    assert.equal(subTotal, 6);
    assert.equal(unsubTotal, 4);
});

const TEARDOWN_CONTINUATIONS = [
    {
        rel: 'src/js/artifact-editor.js', label: 'artifact-editor',
        tokens: ['state.view.destroy();', 'setEditorModalHidden(modal, true)', 'document.removeEventListener("keydown", onKeydown)'],
    },
    {
        rel: 'src/js/plexiscribe.js', label: 'plexiscribe',
        tokens: ['state.peers = new Map();', 'window.ArtifactPanel.closePanel(MODAL_ID)'],
    },
    {
        rel: 'src/js/plexiscript.js', label: 'plexiscript',
        tokens: ['state.debugWorker.terminate();', 'destroyEditorModule();', 'window.ArtifactPanel.closePanel(MODAL_ID)'],
    },
    {
        rel: 'src/js/whiteboard/open-close.js', label: 'whiteboard',
        tokens: ['state.peers = new Map();', 'stopStageResizeObserver();', 'window.ArtifactPanel.closePanel(MODAL_ID)'],
    },
];

test('every artifact close continues past the flag clear into its remaining teardown', () => {
    for (const { rel, label, tokens } of TEARDOWN_CONTINUATIONS) {
        const text = src(rel);
        const unsubAt = text.indexOf('unsubscribeArtifact failed');
        assert.ok(unsubAt !== -1, `${label}: unsubscribe warn present`);
        const flagAt = text.indexOf('state.subscribed = false', unsubAt);
        assert.ok(flagAt !== -1 && flagAt > unsubAt,
            `${label}: flag clear follows the unsubscribe catch`);
        let cursor = flagAt;
        for (const token of tokens) {
            const at = text.indexOf(token, cursor);
            assert.ok(at !== -1 && at - flagAt < 2000,
                `${label}: "${token}" still runs after the flag clear`);
            cursor = at + token.length;
        }
    }
});

test('plexisum hub guards keep the capability check in the try and teardown after the catch', () => {
    const text = src('src/js/suite/apps/plexisum/workspace/realtime.js');
    for (const method of ['subscribe', 'unsubscribe']) {
        const callAt = text.indexOf(`SumRealtime.${method}(`);
        assert.ok(callAt !== -1, `SumRealtime.${method} call present`);
        const tryAt = text.lastIndexOf('try {', callAt);
        assert.ok(tryAt !== -1 && callAt - tryAt < 500,
            `${method}: call sits in the nearest preceding try`);
        const segment = text.slice(tryAt, callAt);
        assert.equal(segment.includes(`typeof SumRealtime?.${method} === 'function'`), true,
            `${method}: capability check is inside the try`);
        assert.equal(segment.slice(segment.indexOf('{') + 1).includes('} catch'), false,
            `${method}: no catch intervenes between the try and the call`);
    }
    const unsubWarnAt = text.indexOf('[PlexiSum] SumRealtime.unsubscribe failed:');
    assert.ok(unsubWarnAt !== -1, 'unsubscribe warn present');
    const clearAt = text.indexOf('window.clearInterval(state.presenceTimer)', unsubWarnAt);
    const unmountAt = text.indexOf('api.unmountUniver();', unsubWarnAt);
    assert.ok(clearAt !== -1 && clearAt > unsubWarnAt,
        'timers are cleared after the unsubscribe catch');
    assert.ok(unmountAt !== -1 && unmountAt > clearAt,
        'teardown continues to unmount after the timer clears');
    const subWarnAt = text.indexOf('[PlexiSum] SumRealtime.subscribe failed:');
    const timerAt = text.indexOf('state.presenceTimer = window.setInterval', subWarnAt);
    assert.ok(subWarnAt !== -1 && timerAt !== -1 && timerAt > subWarnAt,
        'presence timer installs after the subscribe catch');
});

// ── IIFE editors (behavioral: open/close driven through the public API) ────
//
// The structural pins above cannot observe the flag. These drive each
// editor's real open/close with a stub ArtifactPanel (createPanel builds
// the modal node the way the real panel does, openPanel fires onOpen) and
// a recording WS manager. No AppState currentUser is installed, so every
// editor opens read-only: no snapshot timers or persist-on-close writes,
// and the subscribe/unsubscribe guard is the only WS traffic.

const editorPanels = new Map();

function installEditorPanelStub(closedPanels) {
    window.ArtifactPanel = {
        createPanel({ modalId, contentHtml, onOpen }) {
            let el = document.getElementById(modalId);
            if (!el) {
                el = document.createElement('div');
                el.id = modalId;
                el.innerHTML = contentHtml;
                document.body.appendChild(el);
            }
            editorPanels.set(modalId, { onOpen });
        },
        openPanel(id) {
            const panel = editorPanels.get(id);
            if (panel && panel.onOpen) panel.onOpen();
        },
        closePanel(id) { closedPanels.push(id); },
    };
}

const IIFE_EDITORS = [
    {
        label: 'artifact-editor', warnLabel: 'ArtifactEditor', modalId: 'artifact-editor-modal',
        manager: () => ArtifactEditor,
        artifact: { id: 21, title: 'note.txt', artifact_type: 'file', payload: { content: 'hi', filename: 'note.txt' } },
        tornDown: () => {
            const modal = document.getElementById('artifact-editor-modal');
            return Boolean(modal && modal.classList.contains('hidden')
                && modal.getAttribute('aria-hidden') === 'true');
        },
    },
    {
        label: 'plexiscribe', warnLabel: 'Plexiscribe', modalId: 'plexiscribe-modal',
        manager: () => window.PlexiscribeManager,
        artifact: { id: 22, title: 'Doc', artifact_type: 'plexiscribe', payload: { seq: 5 } },
        tornDown: () => window.PlexiscribeManager.getArtifactId() === null,
    },
    {
        label: 'plexiscript', warnLabel: 'Plexiscript', modalId: 'plexiscript-modal',
        manager: () => PlexiscriptManager,
        artifact: { id: 23, title: 'probe.txt', artifact_type: 'plexiscript', payload: { content: 'hi' } },
        tornDown: () => {
            const s = PlexiscriptManager.getContext().state;
            return s.closed === true && s.artifactId === null && s.subscribed === false;
        },
    },
];

function editorCleanup(manager) {
    try { manager.close(); } catch { /* harness cleanup only */ }
    delete window.__STANDALONE__;
    window.WebSocketManager = undefined;
    delete window.ArtifactPanel;
    editorPanels.clear();
    document.body.innerHTML = '';
}

for (const ed of IIFE_EDITORS) {
    test(`${ed.label} successful subscribe unsubscribes exactly once on close`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        const closedPanels = [];
        installEditorPanelStub(closedPanels);
        const subs = [];
        const unsubs = [];
        window.WebSocketManager = {
            subscribeArtifact: (...args) => { subs.push(args); },
            unsubscribeArtifact: (id) => { unsubs.push(id); },
            sendArtifactOp: () => {},
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => ed.manager().open(ed.artifact));
            assert.equal(subs.length, 1, 'exactly one subscribe on open');
            assert.equal(subs[0][0], ed.artifact.id);
            if (ed.label === 'plexiscribe') {
                assert.equal(subs[0][1], 5, 'plexiscribe resumes replay from payload.seq');
            }
            assert.doesNotThrow(() => ed.manager().close());
            assert.deepEqual(unsubs, [ed.artifact.id], 'close unsubscribes the landed id once');
            assert.equal(ed.tornDown(), true, 'teardown completed');
            assert.doesNotThrow(() => ed.manager().close());
            assert.deepEqual(unsubs, [ed.artifact.id], 'a second close does not unsubscribe again');
            assert.equal(warns.length, 0);
        } finally {
            restore();
            editorCleanup(ed.manager());
        }
    });

    test(`${ed.label} close after a failed subscribe never unsubscribes`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        const boom = new Error('socket closing at open');
        const subs = [];
        window.WebSocketManager = {
            subscribeArtifact: (...args) => { subs.push(args); throw boom; },
            sendArtifactOp: () => {},
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => ed.manager().open(ed.artifact));
            assert.equal(subs.length, 1, 'the subscribe was attempted');
            assert.equal(subs[0][0], ed.artifact.id);
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), new RegExp(`\\[${ed.warnLabel}\\] subscribeArtifact failed`));
            assert.equal(warns[0][1], boom);
            const unsubs = [];
            window.WebSocketManager.unsubscribeArtifact = (id) => { unsubs.push(id); };
            assert.doesNotThrow(() => ed.manager().close());
            assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
            assert.equal(ed.tornDown(), true, 'teardown still completes');
            assert.equal(warns.length, 1, 'only the open-time failure warned');
        } finally {
            restore();
            editorCleanup(ed.manager());
        }
    });

    test(`${ed.label} open survives a throwing subscribeArtifact accessor`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        window.WebSocketManager = { sendArtifactOp: () => {} };
        const boom = new Error('subscribe accessor boom');
        Object.defineProperty(window.WebSocketManager, 'subscribeArtifact', {
            configurable: true,
            get() { throw boom; },
        });
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => ed.manager().open(ed.artifact));
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), new RegExp(`\\[${ed.warnLabel}\\] subscribeArtifact failed`));
            assert.equal(warns[0][1], boom);
            const unsubs = [];
            delete window.WebSocketManager.subscribeArtifact;
            window.WebSocketManager.unsubscribeArtifact = (id) => { unsubs.push(id); };
            assert.doesNotThrow(() => ed.manager().close());
            assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
            assert.equal(ed.tornDown(), true, 'teardown still completes');
            assert.equal(warns.length, 1, 'only the open-time failure warned');
        } finally {
            restore();
            delete window.WebSocketManager?.subscribeArtifact;
            editorCleanup(ed.manager());
        }
    });

    test(`${ed.label} open survives a throwing window.WebSocketManager accessor at subscribe`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        const boom = new Error('window accessor boom at subscribe');
        Object.defineProperty(window, 'WebSocketManager', {
            configurable: true,
            get() { throw boom; },
        });
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => ed.manager().open(ed.artifact));
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), new RegExp(`\\[${ed.warnLabel}\\] subscribeArtifact failed`));
            assert.equal(warns[0][1], boom);
            delete window.WebSocketManager;
            const unsubs = [];
            window.WebSocketManager = {
                unsubscribeArtifact: (id) => { unsubs.push(id); },
                sendArtifactOp: () => {},
            };
            assert.doesNotThrow(() => ed.manager().close());
            assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
            assert.equal(ed.tornDown(), true, 'teardown still completes');
            assert.equal(warns.length, 1, 'only the open-time failure warned');
        } finally {
            restore();
            try { delete window.WebSocketManager; } catch { /* accessor already replaced */ }
            window.WebSocketManager = undefined;
            editorCleanup(ed.manager());
        }
    });

    test(`${ed.label} close completes teardown when unsubscribeArtifact throws`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        const subs = [];
        window.WebSocketManager = {
            subscribeArtifact: (...args) => { subs.push(args); },
            sendArtifactOp: () => {},
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => ed.manager().open(ed.artifact));
            assert.equal(subs.length, 1);
            const boom = new Error('unsubscribe send failed');
            window.WebSocketManager.unsubscribeArtifact = () => { throw boom; };
            assert.doesNotThrow(() => ed.manager().close());
            assert.equal(ed.tornDown(), true, 'teardown completes past the throwing unsubscribe');
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), new RegExp(`\\[${ed.warnLabel}\\] unsubscribeArtifact failed`));
            assert.equal(warns[0][1], boom);
            assert.doesNotThrow(() => ed.manager().close());
            assert.equal(warns.length, 1, 'a second close is a no-op');
        } finally {
            restore();
            editorCleanup(ed.manager());
        }
    });

    test(`${ed.label} close completes teardown when the window.WebSocketManager accessor throws`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        window.WebSocketManager = {
            subscribeArtifact: () => {},
            sendArtifactOp: () => {},
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => ed.manager().open(ed.artifact));
            const boom = new Error('window accessor boom');
            Object.defineProperty(window, 'WebSocketManager', {
                configurable: true,
                get() { throw boom; },
            });
            assert.doesNotThrow(() => ed.manager().close());
            assert.equal(ed.tornDown(), true, 'flag clear and teardown run despite the throwing accessor');
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), new RegExp(`\\[${ed.warnLabel}\\] unsubscribeArtifact failed`));
            assert.equal(warns[0][1], boom);
            delete window.WebSocketManager;
            window.WebSocketManager = undefined;
        } finally {
            restore();
            delete window.WebSocketManager;
            window.WebSocketManager = undefined;
            editorCleanup(ed.manager());
        }
    });

    test(`${ed.label} open/close run without a subscribing WS manager (absent and missing-method)`, () => {
        for (const mood of ['absent-manager', 'missing-method', 'manager-gone-at-close']) {
            document.body.innerHTML = '';
            editorPanels.clear();
            installEditorPanelStub([]);
            if (mood === 'absent-manager') window.WebSocketManager = undefined;
            else if (mood === 'missing-method') window.WebSocketManager = { sendArtifactOp: () => {} };
            else window.WebSocketManager = { subscribeArtifact: () => {}, sendArtifactOp: () => {} };
            const { warns, restore } = captureWarns();
            try {
                assert.doesNotThrow(() => ed.manager().open(ed.artifact), mood);
                if (mood === 'manager-gone-at-close') {
                    window.WebSocketManager = undefined;
                }
                assert.doesNotThrow(() => ed.manager().close(), mood);
                assert.equal(ed.tornDown(), true, `${mood}: teardown completes`);
                assert.equal(warns.length, 0, `${mood}: a plain capability miss is not a warning`);
            } finally {
                restore();
                editorCleanup(ed.manager());
            }
        }
    });
}

test('plexiscript standalone open survives a throwing subscribe and still installs the presence timer', () => {
    document.body.innerHTML = '';
    editorPanels.clear();
    installEditorPanelStub([]);
    window.__STANDALONE__ = true;
    const boom = new Error('standalone socket gone');
    const subs = [];
    window.WebSocketManager = {
        subscribeArtifact: (...args) => { subs.push(args); throw boom; },
        sendArtifactOp: () => {},
    };
    const { warns, restore } = captureWarns();
    const state = () => PlexiscriptManager.getContext().state;
    try {
        assert.doesNotThrow(() => PlexiscriptManager.open(
            { id: 24, title: 'solo.txt', artifact_type: 'plexiscript', payload: { content: 'hi' } },
        ));
        assert.equal(subs.length, 1, 'the standalone subscribe was attempted');
        assert.equal(subs[0][0], 24);
        assert.equal(state().subscribed, false, 'a subscribe that never landed must not set the flag');
        assert.ok(state().presenceTimer, 'presence timer installs after the subscribe catch');
        assert.equal(warns.length, 1);
        assert.match(String(warns[0][0]), /\[Plexiscript\] subscribeArtifact failed/);
        assert.equal(warns[0][1], boom);
        const unsubs = [];
        window.WebSocketManager.unsubscribeArtifact = (id) => { unsubs.push(id); };
        assert.doesNotThrow(() => PlexiscriptManager.close());
        assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
        assert.equal(state().closed, true);
        assert.equal(state().presenceTimer, null, 'presence timer cleared on close');
    } finally {
        restore();
        editorCleanup(PlexiscriptManager);
    }
});

test('plexiscript standalone successful subscribe unsubscribes exactly once on close', () => {
    document.body.innerHTML = '';
    editorPanels.clear();
    installEditorPanelStub([]);
    window.__STANDALONE__ = true;
    const subs = [];
    const unsubs = [];
    window.WebSocketManager = {
        subscribeArtifact: (...args) => { subs.push(args); },
        unsubscribeArtifact: (id) => { unsubs.push(id); },
        sendArtifactOp: () => {},
    };
    const { warns, restore } = captureWarns();
    const state = () => PlexiscriptManager.getContext().state;
    try {
        assert.doesNotThrow(() => PlexiscriptManager.open(
            { id: 25, title: 'solo-ok.txt', artifact_type: 'plexiscript', payload: { content: 'hi' } },
        ));
        assert.equal(subs.length, 1, 'exactly one standalone subscribe on open');
        assert.equal(subs[0][0], 25);
        assert.equal(state().subscribed, true, 'a landed standalone subscribe sets the flag');
        assert.ok(state().presenceTimer, 'presence timer installs after the subscribe');
        assert.doesNotThrow(() => PlexiscriptManager.close());
        assert.deepEqual(unsubs, [25], 'close unsubscribes the landed standalone id once');
        assert.equal(state().subscribed, false);
        assert.equal(state().presenceTimer, null, 'presence timer cleared on close');
        assert.doesNotThrow(() => PlexiscriptManager.close());
        assert.deepEqual(unsubs, [25], 'a second close does not unsubscribe again');
        assert.equal(warns.length, 0);
    } finally {
        restore();
        editorCleanup(PlexiscriptManager);
    }
});

for (const mood of ['method-accessor', 'window-accessor']) {
    test(`plexiscript standalone open survives a throwing subscribe accessor (${mood}) and still installs the presence timer`, () => {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        window.__STANDALONE__ = true;
        const boom = new Error(`standalone ${mood} boom`);
        if (mood === 'method-accessor') {
            window.WebSocketManager = { sendArtifactOp: () => {} };
            Object.defineProperty(window.WebSocketManager, 'subscribeArtifact', {
                configurable: true,
                get() { throw boom; },
            });
        } else {
            Object.defineProperty(window, 'WebSocketManager', {
                configurable: true,
                get() { throw boom; },
            });
        }
        const { warns, restore } = captureWarns();
        const state = () => PlexiscriptManager.getContext().state;
        try {
            assert.doesNotThrow(() => PlexiscriptManager.open(
                { id: 26, title: 'solo-accessor.txt', artifact_type: 'plexiscript', payload: { content: 'hi' } },
            ));
            assert.equal(state().subscribed, false, 'the throwing accessor must not set the flag');
            assert.ok(state().presenceTimer, 'presence timer installs after the subscribe catch');
            assert.equal(warns.length, 1);
            assert.match(String(warns[0][0]), /\[Plexiscript\] subscribeArtifact failed/);
            assert.equal(warns[0][1], boom);
            if (mood === 'window-accessor') {
                delete window.WebSocketManager;
                window.WebSocketManager = { sendArtifactOp: () => {} };
            } else {
                delete window.WebSocketManager.subscribeArtifact;
            }
            const unsubs = [];
            window.WebSocketManager.unsubscribeArtifact = (id) => { unsubs.push(id); };
            assert.doesNotThrow(() => PlexiscriptManager.close());
            assert.deepEqual(unsubs, [], 'no unsubscribe for a subscribe that never landed');
            assert.equal(state().closed, true);
            assert.equal(state().presenceTimer, null, 'presence timer cleared on close');
            assert.equal(warns.length, 1, 'only the open-time failure warned');
        } finally {
            restore();
            try { delete window.WebSocketManager; } catch { /* plain-value manager: no-op */ }
            window.WebSocketManager = undefined;
            editorCleanup(PlexiscriptManager);
        }
    });
}

test('plexiscript standalone open runs without a subscribing WS manager (absent and missing-method)', () => {
    for (const mood of ['absent-manager', 'missing-method']) {
        document.body.innerHTML = '';
        editorPanels.clear();
        installEditorPanelStub([]);
        window.__STANDALONE__ = true;
        if (mood === 'absent-manager') window.WebSocketManager = undefined;
        else window.WebSocketManager = { sendArtifactOp: () => {} };
        const { warns, restore } = captureWarns();
        const state = () => PlexiscriptManager.getContext().state;
        try {
            assert.doesNotThrow(() => PlexiscriptManager.open(
                { id: 27, title: 'solo-none.txt', artifact_type: 'plexiscript', payload: { content: 'hi' } },
            ), mood);
            assert.equal(state().subscribed, false, `${mood}: flag stays false`);
            assert.ok(state().presenceTimer, `${mood}: presence timer installs after the missed subscribe`);
            assert.equal(warns.length, 0, `${mood}: a plain capability miss is not a warning`);
            assert.doesNotThrow(() => PlexiscriptManager.close(), mood);
            assert.equal(state().closed, true, `${mood}: teardown completes`);
            assert.equal(state().presenceTimer, null, `${mood}: presence timer cleared on close`);
            assert.equal(warns.length, 0, `${mood}: close after a missed subscribe does not warn`);
        } finally {
            restore();
            editorCleanup(PlexiscriptManager);
        }
    }
});

// ── Whiteboard collab sends + snapshot persistence (behavioral) ────────────
//
// The snapshot_request pins above cover the two sends in open-close.js.
// The sends that run immediately around them — announcePresence at the end
// of open, leavePresence at the start of close, the shared broadcastOp
// helper, and sendCursor — re-read window.WebSocketManager outside any
// try in collab.js, and persistSnapshot re-reads window.PlexiAPI outside
// its await catch. A throwing accessor/send there aborted the open after
// the snapshot timers started, aborted close before leavePresence's
// caller could unsubscribe/clear the flag, or rejected the void-called
// snapshot flush. Each site must warn-and-continue (or, for the snapshot
// upload, toast-and-stay-dirty) like the snapshot_request guard.

function collabHarness(stateExtra = {}) {
    const state = {
        artifactId: 7,
        artifact: { id: 7, payload: {} },
        closed: false,
        readOnly: false,
        dirty: true,
        color: '#ffffff',
        lastCursorSent: 0,
        peers: new Map(),
        participants: new Map(),
        ...stateExtra,
    };
    const collab = createCollab({
        MODAL_ID: 'wb',
        SNAPSHOT_INTERVAL_MS: 1000,
        CURSOR_THROTTLE_MS: 16,
        MAX_CURSORS_AGE_MS: 60000,
        state,
        $: () => null,
        currentUserId: () => 'me',
        currentUserName: () => 'Me',
        colorForPeer: () => '#ffffff',
        serializeBoard: () => JSON.stringify({ strokes: [] }),
        applySnapshotDataUrl() {},
        loadBoardFromPayload() {},
        applyView() {},
        shapeById: () => null,
        replayStrokes() {},
        drawRemoteStroke() {},
        applyRemoteImage() {},
        applyRemoteNote() {},
        applyRemoteTemplate() {},
        renderCursors() {},
    });
    return { collab, state };
}

function sharedCollab(state) {
    return createCollab({
        MODAL_ID: 'wb', SNAPSHOT_INTERVAL_MS: 1000, CURSOR_THROTTLE_MS: 16,
        MAX_CURSORS_AGE_MS: 60000, state, $: () => null,
        currentUserId: () => 'me', currentUserName: () => 'Me',
        colorForPeer: () => '#ffffff', serializeBoard: () => '{}',
        applySnapshotDataUrl() {}, loadBoardFromPayload() {}, applyView() {},
        shapeById: () => null, replayStrokes() {}, drawRemoteStroke() {},
        applyRemoteImage() {}, applyRemoteNote() {}, applyRemoteTemplate() {},
        renderCursors() {},
    });
}

const COLLAB_SENDS = [
    { name: 'announcePresence', op: 'presence' },
    { name: 'leavePresence', op: 'presence_leave' },
    { name: 'broadcastOp', op: 'stroke' },
    { name: 'sendCursor', op: 'cursor' },
];

function invokeCollabSend(collab, name) {
    if (name === 'announcePresence') collab.announcePresence();
    else if (name === 'leavePresence') collab.leavePresence();
    else if (name === 'broadcastOp') collab.broadcastOp('stroke', { points: [] });
    else collab.sendCursor({ x: 1, y: 2 });
}

for (const { name, op } of COLLAB_SENDS) {
    for (const hazard of ['throwing-send', 'method-accessor', 'window-accessor', 'missing-method', 'absent-manager']) {
        test(`whiteboard collab ${name} survives a ${hazard} sendArtifactOp hazard`, () => {
            const { collab, state } = collabHarness();
            const boom = new Error(`${name} ${hazard} boom`);
            const attempts = [];
            if (hazard === 'throwing-send') {
                window.WebSocketManager = {
                    sendArtifactOp: (id, sentOp, payload) => { attempts.push([id, sentOp, payload]); throw boom; },
                };
            } else if (hazard === 'method-accessor') {
                window.WebSocketManager = {};
                Object.defineProperty(window.WebSocketManager, 'sendArtifactOp', {
                    configurable: true,
                    get() { throw boom; },
                });
            } else if (hazard === 'window-accessor') {
                Object.defineProperty(window, 'WebSocketManager', {
                    configurable: true,
                    get() { throw boom; },
                });
            } else if (hazard === 'missing-method') {
                window.WebSocketManager = {};
            } else {
                window.WebSocketManager = undefined;
            }
            const { warns, restore } = captureWarns();
            try {
                assert.doesNotThrow(() => invokeCollabSend(collab, name), `${name}: ${hazard} must not throw`);
                if (hazard === 'throwing-send') {
                    assert.equal(attempts.length, 1, `${name}: the ${op} send was attempted exactly once`);
                    assert.equal(attempts[0][0], 7);
                    assert.equal(attempts[0][1], op);
                }
                if (name === 'sendCursor') {
                    assert.equal(state.lastCursorSent > 0, true,
                        'sendCursor still stamps the throttle before the guarded send');
                }
                if (hazard === 'missing-method' || hazard === 'absent-manager') {
                    assert.equal(warns.length, 0, `${name}: a plain capability miss is not a warning`);
                } else {
                    assert.equal(warns.length, 1, `${name}: exactly one warn for the ${hazard} hazard`);
                    assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
                    assert.equal(warns[0][1], boom);
                }
            } finally {
                restore();
                try { delete window.WebSocketManager; } catch { /* plain-value manager: no-op */ }
                window.WebSocketManager = undefined;
            }
        });
    }
}

test('whiteboard collab broadcastOp stays silent and never sends while read-only', () => {
    const { collab } = collabHarness({ readOnly: true });
    const boom = new Error('read-only accessor boom');
    Object.defineProperty(window, 'WebSocketManager', {
        configurable: true,
        get() { throw boom; },
    });
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => collab.broadcastOp('stroke', { points: [] }));
        assert.equal(warns.length, 0, 'the read-only early return runs before any accessor read');
    } finally {
        restore();
        try { delete window.WebSocketManager; } catch { /* accessor already replaced */ }
        window.WebSocketManager = undefined;
    }
});

for (const mood of ['open', 'standalone']) {
    test(`whiteboard ${mood} open survives a throwing presence send from the real announcePresence`, () => {
        const shared = {
            subscribed: false, artifactId: null, artifact: null, closed: false,
            readOnly: false, dirty: false, color: '#ffffff', lastCursorSent: 0,
            peers: new Map(), participants: new Map(),
        };
        const realCollab = sharedCollab(shared);
        const { ctx, calls, api } = whiteboardHarness({
            state: shared, announcePresence: realCollab.announcePresence,
        });
        if (mood === 'standalone') window.__STANDALONE__ = true;
        window.ArtifactPanel = { openPanel: () => {}, closePanel: () => {} };
        const boom = new Error('presence send failed');
        const ops = [];
        const unsubs = [];
        window.WebSocketManager = {
            subscribeArtifact: () => {},
            unsubscribeArtifact: (id) => { unsubs.push(id); },
            sendArtifactOp: (id, sentOp) => { ops.push(sentOp); if (sentOp === 'presence') throw boom; },
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
            assert.deepEqual(ops, ['snapshot_request', 'presence'],
                'the snapshot request landed before the presence send failed');
            assert.equal(shared.subscribed, true, 'the landed subscription is kept');
            assert.equal(calls.includes('startSnapshotTimer'), true, 'snapshot timer still started');
            assert.equal(warns.length, 1, 'only the presence-send failure warned');
            assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
            assert.equal(warns[0][1], boom);
            assert.doesNotThrow(() => api.closeWhiteboard());
            assert.deepEqual(unsubs, [7], 'close unsubscribes the landed subscription exactly once');
            assert.equal(warns.length, 1);
            assert.equal(ctx.state, shared);
        } finally {
            restore();
            delete window.__STANDALONE__;
            delete window.ArtifactPanel;
            window.WebSocketManager = undefined;
        }
    });
}

test('whiteboard close completes teardown when the real leavePresence send throws', () => {
    const shared = {
        subscribed: false, artifactId: null, artifact: null, closed: false,
        readOnly: false, dirty: false, color: '#ffffff', lastCursorSent: 0,
        peers: new Map([['peer-1', {}]]), participants: new Map(),
    };
    const realCollab = sharedCollab(shared);
    const { calls, api } = whiteboardHarness({
        state: shared, leavePresence: realCollab.leavePresence,
    });
    window.ArtifactPanel = { openPanel: () => {}, closePanel: () => { calls.push('closePanel'); } };
    const boom = new Error('presence_leave send failed');
    const ops = [];
    const unsubs = [];
    window.WebSocketManager = {
        subscribeArtifact: () => {},
        unsubscribeArtifact: (id) => { unsubs.push(id); },
        sendArtifactOp: (id, sentOp) => { ops.push(sentOp); if (sentOp === 'presence_leave') throw boom; },
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => api.openWhiteboard(ARTIFACT, {}));
        assert.equal(shared.subscribed, true, 'the subscribe landed');
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(ops, ['snapshot_request', 'presence_leave'],
            'leavePresence was attempted during close');
        assert.deepEqual(unsubs, [7], 'close still unsubscribes the landed id');
        assert.equal(shared.subscribed, false, 'flag cleared past the throwing leavePresence');
        assert.equal(shared.closed, true, 'teardown still completes');
        assert.equal(shared.artifactId, null);
        assert.equal(shared.peers.size, 0, 'peers cleared');
        assert.equal(calls.includes('stopStageResizeObserver'), true, 'resize observer still stopped');
        assert.equal(calls.includes('closePanel'), true, 'panel still closed');
        assert.equal(warns.length, 1, 'only the presence_leave failure warned');
        assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
        assert.equal(warns[0][1], boom);
        assert.doesNotThrow(() => api.closeWhiteboard());
        assert.deepEqual(ops, ['snapshot_request', 'presence_leave'],
            'a second close does not send presence_leave again');
        assert.deepEqual(unsubs, [7], 'a second close does not unsubscribe again');
        assert.equal(warns.length, 1);
    } finally {
        restore();
        delete window.ArtifactPanel;
        window.WebSocketManager = undefined;
    }
});

for (const mood of ['api-accessor', 'method-accessor', 'absent-api', 'missing-method']) {
    test(`whiteboard persistSnapshot survives a ${mood} PlexiAPI hazard`, async () => {
        const { collab, state } = collabHarness();
        const toasts = [];
        const originalShowToast = window.showToast;
        window.showToast = (message, kind) => { toasts.push({ message, kind }); };
        const boom = new Error('PlexiAPI accessor boom');
        if (mood === 'api-accessor') {
            Object.defineProperty(window, 'PlexiAPI', {
                configurable: true,
                get() { throw boom; },
            });
        } else if (mood === 'method-accessor') {
            window.PlexiAPI = {};
            Object.defineProperty(window.PlexiAPI, 'updateArtifact', {
                configurable: true,
                get() { throw boom; },
            });
        } else if (mood === 'absent-api') {
            window.PlexiAPI = undefined;
        } else {
            window.PlexiAPI = {};
        }
        const { warns, restore } = captureWarns();
        try {
            await assert.doesNotReject(() => collab.persistSnapshot(), `${mood}: snapshot flush must not reject`);
            if (mood === 'api-accessor' || mood === 'method-accessor') {
                assert.equal(state.dirty, true, `${mood}: a failed snapshot upload stays dirty for retry`);
                assert.equal(toasts.length, 1, `${mood}: the save failure is announced once`);
                assert.match(toasts[0].message, /Whiteboard save failed: PlexiAPI accessor boom/);
                assert.equal(toasts[0].kind, 'error');
            } else {
                assert.equal(state.dirty, false, `${mood}: a plain capability miss keeps the flush a no-op`);
                assert.equal(toasts.length, 0, `${mood}: a plain capability miss is not a warning`);
            }
            assert.equal(warns.length, 0, `${mood}: persistSnapshot reports via toast, not console.warn`);
        } finally {
            restore();
            window.showToast = originalShowToast;
            try { delete window.PlexiAPI; } catch { /* plain-value API: no-op */ }
            window.PlexiAPI = undefined;
        }
    });
}

test('whiteboard collab sends keep the sendArtifactOp capability check inside its try', () => {
    const text = src('src/js/whiteboard/collab.js');
    assertCapabilityInsideTry(text, 'sendArtifactOp', 'whiteboard-collab');
    assert.equal((text.match(/window\.WebSocketManager\.sendArtifactOp\(/g) || []).length, 4,
        'whiteboard-collab: four sendArtifactOp call sites');
    assert.equal((text.match(/\[Whiteboard\] sendArtifactOp failed/g) || []).length, 4,
        'whiteboard-collab: one labelled warn per send site');
});

// ── Whiteboard collab sends + snapshot persistence: accessor edges ─────────
//
// The pins above cover the throwing accessor/send itself at each guarded
// site. Still open around the same sites: the early returns that run BEFORE
// any accessor read (read-only presence, no artifact, throttled cursor,
// skipped snapshot flush) must stay silent under a throwing accessor; the
// broadcastMutation wrappers that feed broadcastOp must survive a throwing
// send per kind; a non-function sendArtifactOp is a silent capability miss;
// and persistSnapshot's failure announcement is itself a global read — a
// throwing window.showToast accessor or a throwing toast must not defeat
// the toast-and-stay-dirty path by rejecting into the void-called flush
// (startSnapshotTimer and every `void persistSnapshot()` caller).

function installThrowingWindowAccessor(name, boom) {
    Object.defineProperty(window, name, {
        configurable: true,
        get() { throw boom; },
    });
}

function restoreWindowValue(name, value) {
    try { delete window[name]; } catch { /* accessor already gone */ }
    window[name] = value;
}

for (const mood of ['announce-readonly', 'announce-no-artifact', 'leave-no-artifact', 'cursor-throttled']) {
    test(`whiteboard collab ${mood} never reads a throwing WebSocketManager accessor`, () => {
        const boom = new Error(`${mood} accessor boom`);
        let collab;
        let state;
        if (mood === 'announce-readonly') {
            ({ collab, state } = collabHarness({ readOnly: true }));
        } else if (mood === 'cursor-throttled') {
            ({ collab, state } = collabHarness({ lastCursorSent: Date.now() }));
        } else {
            ({ collab, state } = collabHarness({ artifactId: null }));
        }
        const stampedAt = state.lastCursorSent;
        installThrowingWindowAccessor('WebSocketManager', boom);
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => {
                if (mood === 'announce-readonly' || mood === 'announce-no-artifact') collab.announcePresence();
                else if (mood === 'leave-no-artifact') collab.leavePresence();
                else collab.sendCursor({ x: 1, y: 2 });
            }, `${mood}: the early return runs before any accessor read`);
            assert.equal(warns.length, 0, `${mood}: no warning for a site that never sends`);
            assert.equal(state.lastCursorSent, stampedAt, `${mood}: throttle stamp untouched`);
        } finally {
            restore();
            restoreWindowValue('WebSocketManager', undefined);
        }
    });
}

test('whiteboard collab broadcastOp treats a non-function sendArtifactOp as a silent capability miss', () => {
    const { collab } = collabHarness();
    window.WebSocketManager = { sendArtifactOp: 'not-a-function' };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => collab.broadcastOp('stroke', { points: [] }));
        assert.equal(warns.length, 0, 'a non-function method is a plain capability miss, not a warning');
    } finally {
        restore();
        window.WebSocketManager = undefined;
    }
});

function mutationCollab(stateExtra = {}) {
    const state = {
        artifactId: 7,
        artifact: { id: 7, payload: {} },
        closed: false,
        readOnly: false,
        dirty: true,
        color: '#ffffff',
        lastCursorSent: 0,
        peers: new Map(),
        participants: new Map(),
        textElements: [{ id: 't1' }],
        frames: [{ id: 'f1' }],
        connectors: [{ id: 'c1' }],
        ...stateExtra,
    };
    const collab = createCollab({
        MODAL_ID: 'wb',
        SNAPSHOT_INTERVAL_MS: 1000,
        CURSOR_THROTTLE_MS: 16,
        MAX_CURSORS_AGE_MS: 60000,
        state,
        $: () => null,
        currentUserId: () => 'me',
        currentUserName: () => 'Me',
        colorForPeer: () => '#ffffff',
        serializeBoard: () => '{}',
        applySnapshotDataUrl() {},
        loadBoardFromPayload() {},
        applyView() {},
        shapeById: (id) => (id === 's1' ? { id: 's1' } : null),
        replayStrokes() {},
        drawRemoteStroke() {},
        applyRemoteImage() {},
        applyRemoteNote() {},
        applyRemoteTemplate() {},
        renderCursors() {},
    });
    return { collab, state };
}

const MUTATION_KINDS = [
    { kind: 'shape', id: 's1', op: 'shape_update' },
    { kind: 'text', id: 't1', op: 'text_update' },
    { kind: 'frame', id: 'f1', op: 'frame_update' },
    { kind: 'connector', id: 'c1', op: 'connector_update' },
];

for (const { kind, id, op } of MUTATION_KINDS) {
    test(`whiteboard collab broadcastMutation(${kind}) survives a throwing sendArtifactOp`, () => {
        const { collab } = mutationCollab();
        const boom = new Error(`mutation ${kind} send boom`);
        const attempts = [];
        window.WebSocketManager = {
            sendArtifactOp: (artifactId, sentOp) => { attempts.push([artifactId, sentOp]); throw boom; },
        };
        const { warns, restore } = captureWarns();
        try {
            assert.doesNotThrow(() => collab.broadcastMutation(kind, id));
            assert.deepEqual(attempts, [[7, op]], `${kind}: the ${op} send was attempted exactly once`);
            assert.equal(warns.length, 1, `${kind}: exactly one warn for the throwing send`);
            assert.match(String(warns[0][0]), /\[Whiteboard\] sendArtifactOp failed/);
            assert.equal(warns[0][1], boom);
        } finally {
            restore();
            window.WebSocketManager = undefined;
        }
    });
}

test('whiteboard collab broadcastMutation stays silent while read-only under a throwing accessor', () => {
    const { collab } = mutationCollab({ readOnly: true });
    installThrowingWindowAccessor('WebSocketManager', new Error('mutation read-only boom'));
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => collab.broadcastMutation('text', 't1'));
        assert.equal(warns.length, 0, 'the read-only early return runs before any accessor read');
    } finally {
        restore();
        restoreWindowValue('WebSocketManager', undefined);
    }
});

test('whiteboard collab broadcastMutation sends nothing for an unknown element id', () => {
    const { collab } = mutationCollab();
    const attempts = [];
    window.WebSocketManager = {
        sendArtifactOp: (artifactId, sentOp) => { attempts.push(sentOp); },
    };
    const { warns, restore } = captureWarns();
    try {
        assert.doesNotThrow(() => collab.broadcastMutation('text', 'missing'));
        assert.doesNotThrow(() => collab.broadcastMutation('shape', 'missing'));
        assert.deepEqual(attempts, [], 'no element, no send');
        assert.equal(warns.length, 0);
    } finally {
        restore();
        window.WebSocketManager = undefined;
    }
});

test('whiteboard persistSnapshot announces an error-result upload and stays dirty', async () => {
    const { collab, state } = collabHarness();
    const toasts = [];
    const originalShowToast = window.showToast;
    window.showToast = (message, kind) => { toasts.push({ message, kind }); };
    window.PlexiAPI = {
        updateArtifact: async () => ({ error: { message: 'quota exceeded' } }),
    };
    const payloadBefore = state.artifact.payload;
    const { warns, restore } = captureWarns();
    try {
        await assert.doesNotReject(() => collab.persistSnapshot());
        assert.equal(state.dirty, true, 'an error-result upload stays dirty for retry');
        assert.equal(state.artifact.payload, payloadBefore, 'a failed upload does not replace the board payload');
        assert.equal(toasts.length, 1, 'the save failure is announced once');
        assert.match(toasts[0].message, /Whiteboard save failed: quota exceeded/);
        assert.equal(toasts[0].kind, 'error');
        assert.equal(warns.length, 0, 'persistSnapshot reports via toast, not console.warn');
    } finally {
        restore();
        window.showToast = originalShowToast;
        window.PlexiAPI = undefined;
    }
});

for (const mood of ['api-accessor', 'transport-reject', 'error-result']) {
    test(`whiteboard persistSnapshot survives a throwing showToast on the ${mood} failure path`, async () => {
        const { collab, state } = collabHarness();
        const originalShowToast = window.showToast;
        const toastBoom = new Error('showToast boom');
        if (mood === 'api-accessor') {
            installThrowingWindowAccessor('PlexiAPI', new Error('PlexiAPI accessor boom'));
            installThrowingWindowAccessor('showToast', toastBoom);
        } else if (mood === 'transport-reject') {
            window.PlexiAPI = {
                updateArtifact: async () => { throw new Error('offline'); },
            };
            window.showToast = () => { throw toastBoom; };
        } else {
            window.PlexiAPI = {
                updateArtifact: async () => ({ error: { message: 'nope' } }),
            };
            window.showToast = () => { throw toastBoom; };
        }
        const { warns, restore } = captureWarns();
        try {
            await assert.doesNotReject(() => collab.persistSnapshot(),
                `${mood}: a throwing toast must not reject into the void-called flush`);
            assert.equal(state.dirty, true, `${mood}: the failed snapshot stays dirty for retry`);
            assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
        } finally {
            restore();
            restoreWindowValue('showToast', originalShowToast);
            restoreWindowValue('PlexiAPI', undefined);
        }
    });
}

function persistHarness(stateExtra, serializeBoard) {
    const state = {
        artifactId: 7,
        artifact: { id: 7, payload: {} },
        closed: false,
        readOnly: false,
        dirty: true,
        color: '#ffffff',
        lastCursorSent: 0,
        peers: new Map(),
        participants: new Map(),
        ...stateExtra,
    };
    const collab = createCollab({
        MODAL_ID: 'wb',
        SNAPSHOT_INTERVAL_MS: 1000,
        CURSOR_THROTTLE_MS: 16,
        MAX_CURSORS_AGE_MS: 60000,
        state,
        $: () => null,
        currentUserId: () => 'me',
        currentUserName: () => 'Me',
        colorForPeer: () => '#ffffff',
        serializeBoard,
        applySnapshotDataUrl() {},
        loadBoardFromPayload() {},
        applyView() {},
        shapeById: () => null,
        replayStrokes() {},
        drawRemoteStroke() {},
        applyRemoteImage() {},
        applyRemoteNote() {},
        applyRemoteTemplate() {},
        renderCursors() {},
    });
    return { collab, state };
}

for (const mood of ['readonly', 'closed', 'not-dirty', 'no-artifact']) {
    test(`whiteboard persistSnapshot ${mood} skip never reads throwing PlexiAPI/showToast accessors`, async () => {
        let serializes = 0;
        const extra = mood === 'readonly' ? { readOnly: true }
            : mood === 'closed' ? { closed: true }
            : mood === 'not-dirty' ? { dirty: false }
            : { artifactId: null };
        const { collab, state } = persistHarness(extra, () => { serializes += 1; return '{}'; });
        installThrowingWindowAccessor('PlexiAPI', new Error('PlexiAPI accessor boom'));
        installThrowingWindowAccessor('showToast', new Error('showToast accessor boom'));
        const dirtyBefore = state.dirty;
        try {
            await assert.doesNotReject(() => collab.persistSnapshot(), `${mood}: the skip must not reject`);
            assert.equal(serializes, 0, `${mood}: the skip runs before serializeBoard`);
            assert.equal(state.dirty, dirtyBefore, `${mood}: dirty flag untouched by the skip`);
        } finally {
            restoreWindowValue('showToast', () => {});
            restoreWindowValue('PlexiAPI', undefined);
        }
    });
}

test('whiteboard persistSnapshot never reads PlexiAPI when serializeBoard yields no board data', async () => {
    let serializes = 0;
    const { collab, state } = persistHarness({}, () => { serializes += 1; return ''; });
    const originalShowToast = window.showToast;
    installThrowingWindowAccessor('PlexiAPI', new Error('PlexiAPI accessor boom'));
    installThrowingWindowAccessor('showToast', new Error('showToast accessor boom'));
    try {
        await assert.doesNotReject(() => collab.persistSnapshot());
        assert.equal(serializes, 1, 'the board was serialized once before the bail-out');
        assert.equal(state.dirty, true, 'no board data leaves the snapshot pending');
    } finally {
        restoreWindowValue('showToast', originalShowToast);
        restoreWindowValue('PlexiAPI', undefined);
    }
});
