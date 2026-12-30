/**
 * Plexichat WebSocket Connection Handler
 */

import { handleGatewayDispatch } from './websocket-dispatch';
import { stringifySnowflakeIds } from './snowflakes.js';
// The security-logout and certificate-warning modals interpolate gateway/
// server-derived data into innerHTML. Use the statically imported helpers,
// never the plain writable `window.escapeHtml` / `window.sanitizeUrl` bridges
// that any page script or DOM-clobbering gadget can replace with an identity
// (or attacker) function.
import { escapeAttribute, escapeHtml, sanitizeUrl } from './ui/sanitize.js';

var WS_OPCODES = window.WS_OPCODES || {
    DISPATCH: 0,
    HEARTBEAT: 1,
    IDENTIFY: 2,
    PRESENCE_UPDATE: 3,
    VOICE_STATE_UPDATE: 4,
    RESUME: 6,
    RECONNECT: 7,
    REQUEST_GUILD_MEMBERS: 8,
    INVALID_SESSION: 9,
    HELLO: 10,
    HEARTBEAT_ACK: 11,
    SERVER_STATUS: 12,
    VERSION_CHECK: 13,
    // Voice signaling opcodes
    VOICE_CONNECT: 20,
    VOICE_DISCONNECT: 21,
    VOICE_SDP_OFFER: 22,
    VOICE_SDP_ANSWER: 23,
    VOICE_ICE_CANDIDATE: 24,
    VOICE_SPEAKING: 25,
    VOICE_QUALITY: 26,
    // Application interaction opcodes
    INTERACTION_CREATE: 30,
    INTERACTION_RESPONSE: 31,
    // Typing indicator opcodes
    TYPING_START: 40,
    TYPING_STOP: 41,
    // Channel ratchet (server-managed message encryption)
    RATCHET_UPDATE: 50,
    // Artifact real-time fabric (collaborative editors, whiteboards, canvases)
    ARTIFACT_SUBSCRIBE: 60,
    ARTIFACT_UNSUBSCRIBE: 61,
    ARTIFACT_OP: 62,
    ARTIFACT_SYNC: 63,
    // Server rejected a stale artifact op (opcode 68): the op's rev was
    // older than the committed revision, so it was dropped without being
    // persisted or relayed. The sender must re-fetch and re-base.
    ARTIFACT_OP_REJECTED: 68,
    // PlexiSum real-time fabric (collaborative workbooks)
    SUM_SUBSCRIBE: 64,
    SUM_UNSUBSCRIBE: 65,
    SUM_OP: 66,
    SUM_SYNC: 67
};

/**
 * Coarse state scopes used for coalescing. Several events in one burst usually
 * touch the same channel/guild; collapsing them to one scope per burst is what
 * lets the state layer notify subscribers once instead of once per frame.
 * @param {string} eventType
 * @param {*} data
 * @returns {string}
 */
function scopeForEvent(eventType, data) {
    const d = data && typeof data === 'object' ? data : {};
    if (typeof eventType === 'string' && eventType.startsWith('MESSAGE') ||
        typeof eventType === 'string' && eventType.startsWith('TYPING')) {
        return d.channel_id != null ? `channel:${d.channel_id}` : 'messages';
    }
    if (eventType === 'PRESENCE_UPDATE' || eventType === 'USER_UPDATE' ||
        (typeof eventType === 'string' && eventType.startsWith('GUILD_MEMBER'))) {
        const guild = d.guild_id != null ? d.guild_id : d.server_id;
        return guild != null ? `guild:${guild}` : 'members';
    }
    return eventType;
}

// Gateway sequences are non-negative integers. A malformed frame can carry an
// Infinity/NaN/fractional/negative `s`; feeding that straight into the replay
// dedup floor either silences every later dispatch (s=Infinity becomes a floor
// nothing can exceed) or lets replays through. Normalize once at ingress;
// null means "not a usable sequence" and is treated as unsequenced.
function normalizeSequence(s) {
    if (typeof s !== 'number' && typeof s !== 'string') return null;
    if (s === '') return null;
    const n = Number(s);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// Gateway frames are JSON. JSON.parse keeps `__proto__` as an ordinary *own*
// key (it never invokes the setter), so a frame such as
// {"__proto__":{"op":0,"t":"READY"},"foo":1} could otherwise *inherit* op/t/d
// and be routed as a forged DISPATCH. Nested payloads can be poisoned the same
// way. stringifySnowflakeIds() already drops `__proto__`, `constructor` and
// `prototype` at EVERY object it copies (see UNSAFE_COPY_KEYS in
// snowflakes.js) — i.e. on the whole frame, recursively — while it normalizes
// ids. A separate strip pass therefore deep-copied every frame twice for no
// extra safety, so the receive boundary uses that single guarded copy. Keep the
// invariant explicit here: any future change to stringifySnowflakeIds() must
// preserve its unsafe-key filtering or this boundary loses the protection.
//
// Own the filter contract locally too. Every untrusted copy boundary owns its
// dump-key guard; keeping the explicit list here makes the guarantee locally
// verifiable instead of resting entirely on the helper. This is a cheap
// own-property check over three fixed names -- it does NOT walk or re-copy the
// frame, so the receive boundary still enumerates each object exactly once.
const UNSAFE_COPY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasUnsafeFrameOwnKey(value) {
    if (!value || typeof value !== 'object') return false;
    for (const key of UNSAFE_COPY_KEYS) {
        if (Object.prototype.hasOwnProperty.call(value, key)) return true;
    }
    return false;
}

// Heartbeat cadence is carried in the server's HELLO frame and is therefore
// attacker-influenced. Clamp it before it reaches setInterval: 0/negative/NaN
// would otherwise spin the timer in a tight loop (CPU + gateway flood), a tiny
// value would hammer the server, and an absurdly large value disables zombie
// detection. A missing/malformed value falls back to the safe default.
var HEARTBEAT_DEFAULT_MS = 30000;
var HEARTBEAT_MIN_MS = 1000;
var HEARTBEAT_MAX_MS = 120000;
function safeHeartbeatInterval(interval) {
    const parsed = Number(interval);
    if (!Number.isFinite(parsed) || parsed <= 0) return HEARTBEAT_DEFAULT_MS;
    return Math.min(HEARTBEAT_MAX_MS, Math.max(HEARTBEAT_MIN_MS, parsed));
}

var WebSocketManager = window.WebSocketManager || {
    url: null,
    heartbeatInterval: null,
    reconnectTimeout: null,
    lastSequence: null,
    sessionId: null,
    isTabHidden: false,
    wasConnectedBeforeHide: false,
    // True when a backoff retry was queued at the moment the tab was hidden.
    // The retry timer is cleared while hidden, so this flag is what lets the
    // visibility handler resume the outage's reconnect loop on return.
    reconnectPendingBeforeHide: false,
    // Per-tab identity stamped onto artifact ops so the server's ack/relay
    // echo can be recognized (and ignored) as our own edit instead of being
    // re-applied as a remote op. Unique per tab so cross-tab sync still works.
    clientId: 'ws-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36),

    // Bounded coalescing queue for high-frequency, idempotent state dispatches.
    // A busy channel can push hundreds of presence/typing/reaction frames in a
    // single task. Dispatching each one synchronously meant N state mutations
    // and N subscriber notifications back-to-back (a jank spike). These frames
    // are queued and drained once per microtask inside a single state batch;
    // the queue is hard-bounded so a flood can never pin unbounded payloads.
    MAX_EVENT_QUEUE: 512,
    eventQueue: [],
    eventFlushScheduled: false,
    eventDroppedCount: 0,
    // Only these event types are deferred. Ordering-sensitive/latency-critical
    // dispatches (READY, MESSAGE_CREATE, voice, ...) keep the synchronous path.
    // The additions below are all idempotent state merges (reaction/receipt
    // counts, bookmark rows, notification read flags, edit merge): FIFO order is
    // preserved inside the queue, so batching them cannot reorder an event
    // relative to another queued event. They previously paid one state batch
    // (and one subscriber notification) per frame during a busy-channel burst.
    BATCHABLE_EVENTS: new Set([
        'TYPING_START',
        'TYPING_STOP',
        'PRESENCE_UPDATE',
        'MESSAGE_ACK',
        'MESSAGE_UPDATE',
        'MESSAGE_REACTION_ADD',
        'MESSAGE_REACTION_REMOVE',
        'MESSAGE_REACTION_REMOVE_EMOJI',
        'MESSAGE_REACTION_REMOVE_ALL',
        'MESSAGE_BOOKMARK_ADD',
        'MESSAGE_BOOKMARK_REMOVE',
        'GUILD_MEMBER_UPDATE',
        'USER_UPDATE',
        'POLL_UPDATE',
        'NOTIFICATION_CREATE',
        'NOTIFICATION_UPDATE',
    ]),

    // A RESUME replays buffered NOTIFICATION_CREATE frames that were already
    // applied live. NotificationManager dedups by id, but that is a linear scan
    // plus a full notification re-render for every duplicate. Keep a bounded
    // FIFO of ids at the ingress so replays are dropped in O(1) and the seen
    // set itself can never grow without limit. The server signals edits with
    // NOTIFICATION_UPDATE, so a repeated CREATE id is always a replay.
    MAX_SEEN_NOTIFICATIONS: 512,
    seenNotificationIds: new Set(),
    droppedNotificationReplays: 0,

    // Byte-identical gateway frames (HEARTBEAT_ACK, RESUME replays, repeated
    // presence/typing frames) were each paying a fresh JSON.parse at the
    // receive boundary. Memoize the PARSED form of identical raw frames in a
    // bounded FIFO. Only the parse is cached: every frame still runs BOTH
    // receive-boundary guard (stringifySnowflakeIds)
    // below, and the cached object is never handed to a handler, so no handler
    // can mutate a future frame through it. Oversized frames bypass the cache
    // so a flood of unique multi-MB payloads cannot pin memory.
    MAX_PARSED_FRAME_CACHE: 32,
    MAX_PARSED_FRAME_CACHE_BYTES: 262144,
    parsedFrameCache: new Map(),
    parsedFrameHits: 0,
    parsedFrameMisses: 0,

    connect() {
        if (AppState.ws && AppState.ws.readyState === WebSocket.OPEN) return;

        // Don't try to connect if tab is hidden
        if (this.isTabHidden) {
            return;
        }

        this.url = window.PLEXICHAT_WS_URL;

        if (!this.url) {
            const cfg = window.PLEXICHAT_CONFIG || {};
            if (cfg.serverUrl) {
                const protocol = cfg.serverUrl.startsWith('https') ? 'wss:' : 'ws:';
                const host = new URL(cfg.serverUrl).host;
                this.url = protocol + '//' + host + '/gateway';
            }
        }

        if (!this.url) {
            let host = window.location.host;
            host = host.replace(':5000', ':8000');
            this.url = (window.location.protocol === 'https:' ? 'wss://' : 'ws://') +
                host + '/gateway';
        }

        try {
            AppState.ws = new WebSocket(this.url);
            AppState.ws.onopen = () => this.onOpen();
            AppState.ws.onmessage = (e) => this.onMessage(e);
            AppState.ws.onclose = (e) => this.onClose(e);
            AppState.ws.onerror = (e) => this.onError(e);
        } catch (err) {
            console.error('WebSocket connection failed:', err);
            this.scheduleReconnect();
        }
    },

    /**
     * Setup visibility change handler to gracefully handle tab hide/show
     */
    setupVisibilityHandler() {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.isTabHidden = true;
                // Typing indicators are ephemeral, second-grained state: each
                // remote typist is kept alive by a 7s expiry timer and by
                // TYPING_STOP frames. A background tab has its timers
                // throttled (or frozen) and may be suspended for minutes, so
                // the indicator could outlive the typing it describes. Drop
                // it (and our own typing broadcast) instead of carrying it
                // across the suspension; the next TYPING_START frame
                // repopulates a typist who is still typing.
                window.MessageState?.clearAllTypingState?.();
                // A handshake that is still in flight is live work too: if it
                // fails while hidden, onClose() returns early and nothing else
                // would retry on return. Treat it like an open socket so the
                // show branch resumes the connection instead of stranding it.
                this.wasConnectedBeforeHide = this.isConnected() ||
                    Boolean(AppState.ws && AppState.ws.readyState === WebSocket.CONNECTING);
                // A retry may already be queued for an outage. Clearing it
                // below used to strand the client offline for good: on return
                // the handler only reconnected if the socket had been OPEN
                // before hiding, which it is not while an outage is retrying.
                this.reconnectPendingBeforeHide = Boolean(this.reconnectTimeout);
                // Clear any pending reconnect attempts
                if (this.reconnectTimeout) {
                    clearTimeout(this.reconnectTimeout);
                    this.reconnectTimeout = null;
                }
            } else {
                this.isTabHidden = false;
                // Anything tracked while hidden is untrustworthy: the socket
                // may have kept delivering TYPING_START frames whose expiry
                // timers were throttled, and stops missed while suspended are
                // never replayed. Clear again before the page is visible, so
                // the first thing the user sees is never a stale typist.
                window.MessageState?.clearAllTypingState?.();
                const resumeReconnect = this.wasConnectedBeforeHide
                    || this.reconnectPendingBeforeHide;
                this.wasConnectedBeforeHide = false;
                this.reconnectPendingBeforeHide = false;
                // Tab became visible again - reconnect if the socket was live
                // before hiding or an outage retry was in flight. Skip while a
                // handshake is still in flight: connect() would stack a second
                // socket on top of it and orphan the first.
                const connecting = Boolean(
                    AppState.ws && AppState.ws.readyState === WebSocket.CONNECTING);
                if (resumeReconnect && !this.isConnected() && !connecting) {
                    console.log('Tab visible again, reconnecting WebSocket...');
                    AppState.wsReconnectAttempts = 0; // Reset attempts for fresh reconnect
                    this.connect();
                }
            }
        });
    },

    onOpen() {
        console.log('WebSocket connected');
        AppState.wsReconnectAttempts = 0;
        // NOTE: canResume is deliberately NOT reset here. The flag must
        // survive the socket-open event so that HELLO-after-reconnect takes
        // the resume() branch; it is only cleared when the server invalidates
        // the session (INVALID_SESSION) or a fresh READY replaces it.
        this._certWarningShown = false; // Reset cert-warning flag after a successful connect
        // Auto-close the certificate warning modal if it was showing
        const certModal = document.getElementById('cert-warning-modal');
        if (certModal) certModal.remove();
        // Notify app that WS is connected (stops redundant polling)
        if (typeof onWebSocketStateChange === 'function') {
            onWebSocketStateChange(true);
        }
    },

    onMessage(event) {
        try {
            // Pass the raw frame through; handleMessage parses it via the
            // bounded memo and applies the receive-boundary guards. A malformed
            // frame still throws here and is reported as before.
            this.handleMessage(event.data);
        } catch (err) {
            console.error('Failed to parse WebSocket message:', err);
        }
    },

    handleMessage(rawData) {
        // Normalize inbound ids at the receive boundary, mirroring the send
        // funnel. A frame that (regression) carries a numeric snowflake would
        // otherwise round past 2**53 and poison every comparison and cache key
        // derived from it. Non-id values are untouched.
        // The parse is memoized for byte-identical frames, but this guard runs
        // on EVERY frame: stringifySnowflakeIds() both coerces ids to strings
        // and drops prototype-dangerous keys while building the fresh copy. A
        // cached parse of a poisoned frame is therefore sanitized exactly like
        // a new one, and handlers only ever see the fresh, guarded copy.
        const data = stringifySnowflakeIds(this._parseInboundFrame(rawData));
        // Defense in depth: the single guarded copy above must have dropped
        // every dump key. Verify that with own-property checks (no second copy
        // and no frame enumeration) and refuse a frame whose poison survived,
        // so a future regression in the copy helper cannot dispatch a forged
        // op/t/d or an inherited privilege flag.
        if (hasUnsafeFrameOwnKey(data)) return;
        const { op, d, s, t } = data;

        // Validate the sequence before it can touch the dedup floor. Invalid
        // values are treated as unsequenced frames, never as a replay cursor.
        const seq = normalizeSequence(s);
        if (seq != null && seq > 0) this.lastSequence = seq;

        switch (op) {
            case WS_OPCODES.HELLO:
                // `d` is optional in a malformed/hostile frame; never deref it
                // blindly or the throw aborts identify()/resume() and strands
                // the connection with no auth frame ever sent.
                this.startHeartbeat(d && d.heartbeat_interval);
                // Try to resume if we have a session, otherwise identify
                if (this.canResume && this.sessionId) {
                    this.resume();
                } else {
                    this.identify();
                }
                break;

            case WS_OPCODES.HEARTBEAT_ACK:
                this._lastHeartbeatAckAt = Date.now();
                break;

            case WS_OPCODES.DISPATCH:
                // A brand-new session (READY) restarts the server-side
                // sequence at 1. Any dedup floor left over from a previous
                // session would swallow the new READY and every subsequent
                // low-numbered dispatch, so discard it as soon as the new
                // session begins (covers re-identify after INVALID_SESSION,
                // non-resumable closes, and failed resumes).
                if (t === 'READY') {
                    this.lastAppliedSequence = null;
                    // A fresh server session restarts its sequence at 1. Drop
                    // the previous session's *received* cursor too: it is no
                    // longer meaningful, and a READY that arrives without its
                    // own `s` (malformed/hostile frame) would otherwise leave
                    // the stale high-water mark for the READY dispatch handler
                    // to re-adopt as the dedup floor, swallowing every
                    // low-sequence event in the new session.
                    this.lastSequence = null;
                    // A fresh session restarts notification ids at 1; a stale
                    // seen-set would silently swallow the first real creates.
                    this.seenNotificationIds.clear();
                }
                // De-duplicate replayed events: after a RESUME the server
                // replays buffered events with s > client_seq, but any event
                // delivered live during that window is also streamed again.
                // RESUMED is exempt: it is a session-boundary marker, not a
                // replayed data event, and its `s` is the session high-water
                // mark. On a clean resume (nothing buffered while away) that
                // mark equals the applied cursor, so the floor check would
                // drop it and skip the dispatch handler that re-pins Sum
                // subscriptions the server dropped on disconnect. The floor
                // still does not advance on RESUMED (see below), so buffered
                // replays in (floor, M] are delivered normally.
                else if (t !== 'RESUMED' && seq != null && seq > 0 && this.lastAppliedSequence &&
                         seq <= this.lastAppliedSequence) {
                    break;
                }
                // RESUMED carries the session's LATEST sequence (M), while
                // the replayed events that follow carry s in (N, M]. Raising
                // the dedup floor to M here would discard every replayed
                // event as a duplicate; instead leave the floor untouched so
                // the buffered events replay naturally and advance it.
                if (seq != null && seq > 0 && t !== 'RESUMED') this.lastAppliedSequence = seq;
                // Replayed notification creates carry a new sequence, so the
                // floor above cannot catch them. Drop them here instead; the
                // bounded seen-set is the only per-notification state we keep.
                if (t === 'NOTIFICATION_CREATE' && d && d.id != null &&
                    this.isDuplicateNotification(d.id)) {
                    break;
                }
                // Presence is resolved once per rendered row; a dispatch can
                // change relationship/member presence, so drop the memo before
                // any handler reads it (the flush clears it once for a burst).
                if (window.MessageState && typeof window.MessageState.invalidatePresenceMemo === 'function') {
                    window.MessageState.invalidatePresenceMemo();
                }
                this.routeDispatch(t, d);
                break;

            case WS_OPCODES.RECONNECT:
                this.reconnect();
                break;

            case WS_OPCODES.INVALID_SESSION:
                // Discord-style op-9 semantics: d === true means the session
                // is still valid and the resume attempt merely raced an
                // active connection, so keep sessionId/canResume and let the
                // reconnect take the resume() path (F8). Only d === false
                // invalidates the session and forces a fresh IDENTIFY.
                if (d === true || (d && d.resumable === true)) {
                    this.scheduleReconnect();
                } else {
                    this.sessionId = null;
                    this.canResume = false; // Server rejected the session; must re-identify
                    setTimeout(() => this.identify(), 1000);
                }
                break;

            case WS_OPCODES.RATCHET_UPDATE: {
                // The gateway sequences ratchet rotations with the same
                // counter as DISPATCH frames (op 50 carries `s` and is stored
                // in the session replay buffer), but a raw op-50 frame was
                // routed straight to the dispatcher, skipping the replay
                // dedup gate the DISPATCH branch applies above. A stale or
                // duplicate rotation replayed after a RESUME would therefore
                // re-invalidate a freshly loaded ratchet interval (duplicate
                // side effect / transient decrypt failure), and because the
                // applied cursor never advanced past these frames the server
                // replayed them again on every resume. Apply the same floor
                // check + advance here before touching state.
                if (seq != null && seq > 0 && this.lastAppliedSequence &&
                    seq <= this.lastAppliedSequence) {
                    break;
                }
                if (seq != null && seq > 0) this.lastAppliedSequence = seq;
                // The server sends ratchet rotations as a raw op-50 frame
                // (not a DISPATCH), so route it explicitly.
                this.handleDispatch(t || 'RATCHET_UPDATE', d);
                break;
            }

            case WS_OPCODES.SERVER_STATUS:
                this.handleServerStatus(d);
                break;

            case WS_OPCODES.VERSION_CHECK:
                if (d.update_required) {
                    window.showToast('Client update required. Please refresh the page.', 'warning');
                }
                break;

            case WS_OPCODES.VOICE_SDP_ANSWER:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSDPAnswer(d);
                }
                break;

            case WS_OPCODES.VOICE_SDP_OFFER:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSDPOffer(d);
                }
                break;

            case WS_OPCODES.VOICE_ICE_CANDIDATE:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleICECandidate(d);
                }
                break;

            case WS_OPCODES.VOICE_QUALITY:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleQualityUpdate(d);
                }
                break;

            case WS_OPCODES.VOICE_SPEAKING:
                if (typeof VoiceManager !== 'undefined') {
                    VoiceManager.handleSpeakingUpdate(d);
                }
                break;

            case WS_OPCODES.ARTIFACT_OP: {
                const artifactId = d && d.artifact_id;
                const op = d && d.op;
                if (artifactId != null && op && typeof op.op_type !== 'undefined') {
                    // Ack/echo protocol: an op stamped with THIS tab's
                    // client_id is our own edit coming back (relay or seq
                    // ack) - never re-apply it as a remote op. Ops carrying
                    // another id (other tabs/managers, e.g. PlexiScribe's OT
                    // client ids) still flow through so their owners can
                    // process acknowledgements themselves.
                    const ownEcho =
                        op.client_id != null &&
                        String(op.client_id) === String(this.clientId);
                    if (!ownEcho) {
                        if (typeof window.ArtifactEditor !== 'undefined' &&
                            typeof window.ArtifactEditor.handleRemoteOp === 'function') {
                            window.ArtifactEditor.handleRemoteOp(artifactId, d.actor_id, op);
                        }
                        if (typeof window.WhiteboardManager !== 'undefined' &&
                            typeof window.WhiteboardManager.handleRemoteOp === 'function') {
                            window.WhiteboardManager.handleRemoteOp(artifactId, d.actor_id, op);
                        }
                        if (typeof window.PlexiscribeManager !== 'undefined' &&
                            typeof window.PlexiscribeManager.handleRemoteOp === 'function') {
                            window.PlexiscribeManager.handleRemoteOp(artifactId, d.actor_id, op, d.seq);
                        }
                        if (typeof window.PlexiscriptManager !== 'undefined' &&
                            typeof window.PlexiscriptManager.handleRemoteOp === 'function') {
                            window.PlexiscriptManager.handleRemoteOp(artifactId, d.actor_id, op);
                        }
                    }
                }
                break;
            }

            case WS_OPCODES.ARTIFACT_OP_REJECTED: {
                // A stale edit op (rev older than the committed revision) was
                // dropped server-side; the frame echoes the offending op so
                // the owning tab can re-fetch and re-base (see
                // send_artifact_op_rejected in src/api/websocket/artifacts.py).
                const artifactId = d && d.artifact_id;
                if (artifactId != null &&
                    typeof window.ArtifactEditor !== 'undefined' &&
                    typeof window.ArtifactEditor.handleRemoteRejected === 'function') {
                    window.ArtifactEditor.handleRemoteRejected(artifactId, d);
                }
                break;
            }

            case WS_OPCODES.ARTIFACT_SYNC: {
                const artifactId = d && d.artifact_id;
                const inlineSnapshot = d && d.snapshot;
                if (artifactId != null) {
                    // L36: the gateway omits oversized payloads from the sync
                    // frame (snapshot_truncated) so N concurrent late joins
                    // don't push N x 1MB frames. Fetch the body over REST and
                    // feed it to the same handlers so behavior is identical.
                    const applySync = (snapshot) => {
                        if (!snapshot) return;
                        // The frame's top-level `rev` is the committed column
                        // value (migration 002) — authoritative even when the
                        // payload omits one. Merge it in so editors restore
                        // their rev chain from the column, not a payload hint.
                        if (d && typeof d.rev === 'number' && snapshot.rev == null) {
                            snapshot = Object.assign({}, snapshot, { rev: d.rev });
                        }
                        if (typeof window.ArtifactEditor !== 'undefined' &&
                            typeof window.ArtifactEditor.handleRemoteSync === 'function') {
                            window.ArtifactEditor.handleRemoteSync(artifactId, snapshot);
                        }
                        if (typeof window.WhiteboardManager !== 'undefined' &&
                            typeof window.WhiteboardManager.handleRemoteSync === 'function') {
                            window.WhiteboardManager.handleRemoteSync(artifactId, snapshot);
                        }
                        if (typeof window.PlexiscribeManager !== 'undefined' &&
                            typeof window.PlexiscribeManager.handleRemoteSync === 'function') {
                            window.PlexiscribeManager.handleRemoteSync(artifactId, snapshot, d.ops);
                        }
                        if (typeof window.PlexiscriptManager !== 'undefined' &&
                            typeof window.PlexiscriptManager.handleRemoteSync === 'function') {
                            window.PlexiscriptManager.handleRemoteSync(artifactId, snapshot);
                        }
                    };
                    if (d && d.snapshot_truncated &&
                        typeof window.PlexiAPI !== 'undefined' &&
                        typeof window.PlexiAPI.getArtifact === 'function') {
                        Promise.resolve(window.PlexiAPI.getArtifact(artifactId))
                            .then((resp) => {
                                const fetched = (resp && resp.artifact) ? resp.artifact : resp;
                                if (fetched && fetched.payload && typeof fetched.payload === 'object') {
                                    // REST responses carry the committed rev at
                                    // the top level; hand it to applySync via a
                                    // synthetic frame field.
                                    applySync(Object.assign({}, fetched.payload, {
                                        rev: typeof fetched.rev === 'number' ? fetched.rev : undefined,
                                    }));
                                } else {
                                    applySync(inlineSnapshot);
                                }
                            })
                            .catch((e) => {
                                console.warn('Artifact snapshot fetch failed:', e);
                                applySync(inlineSnapshot);
                            });
                    } else {
                        applySync(inlineSnapshot);
                    }
                }
                break;
            }

            case WS_OPCODES.SUM_OP: {
                if (typeof window.SumRealtime !== 'undefined' &&
                    typeof window.SumRealtime.handleGatewayOp === 'function') {
                    window.SumRealtime.handleGatewayOp(d);
                }
                break;
            }

            case WS_OPCODES.SUM_SYNC: {
                if (typeof window.SumRealtime !== 'undefined' &&
                    typeof window.SumRealtime.handleGatewaySync === 'function') {
                    window.SumRealtime.handleGatewaySync(d);
                }
                break;
            }
        }
    },

    // DISPATCH event routing lives in ./websocket-dispatch.js (extracted
    // to keep this facade module small); the public contract is unchanged.
    handleDispatch(eventType, data) {
        handleGatewayDispatch(this, eventType, data);
    },

    /**
     * Fan a dispatch either straight to its handler (ordering-sensitive
     * events) or into the bounded coalescing queue (high-frequency state
     * events). Sequence/dedup bookkeeping happens before this method in
     * handleMessage, so deferring application cannot admit replays.
     */
    routeDispatch(eventType, data) {
        if (this.BATCHABLE_EVENTS && this.BATCHABLE_EVENTS.has(eventType)) {
            this.enqueueDispatch(eventType, data);
        } else {
            this.handleDispatch(eventType, data);
        }
    },

    /** Queue one dispatch, evicting the oldest when the bound is exceeded. */
    enqueueDispatch(eventType, data) {
        const queue = this.eventQueue;
        const cap = Math.max(1, Number(this.MAX_EVENT_QUEUE) || 512);
        if (queue.length >= cap) {
            queue.shift(); // newest state wins; keeps the queue strictly bounded
            this.eventDroppedCount += 1;
        }
        queue.push({ eventType, data });
        this.scheduleEventFlush();
    },

    /** Schedule a single microtask flush for the whole burst. */
    scheduleEventFlush() {
        if (this.eventFlushScheduled) return;
        this.eventFlushScheduled = true;
        const flush = () => {
            this.eventFlushScheduled = false;
            this.flushEventQueue();
        };
        // A resolved-promise continuation is a microtask; avoids depending on
        // the window.queueMicrotask global (eslint no-undef in this tree).
        Promise.resolve().then(flush);
    },

    /**
     * Drain the queue in FIFO order inside one state batch. Every handler still
     * runs (no behaviour is dropped) and ordering is preserved; only the *when*
     * is coalesced. Returns the number of events applied (useful for tests).
     */
    flushEventQueue() {
        if (this.eventQueue.length === 0) return 0;
        const pending = this.eventQueue;
        this.eventQueue = [];
        const batching = (typeof window !== 'undefined' && window.StateBatching) || null;
        const canBatch = batching && typeof batching.beginStateBatch === 'function' &&
            typeof batching.endStateBatch === 'function';
        const messageState = (typeof window !== 'undefined' && window.MessageState) || null;
        // Presence resolution is memoized for rendering. One clear per burst
        // (not per frame) keeps every handler reading fresh relationship state.
        if (messageState && typeof messageState.invalidatePresenceMemo === 'function') {
            messageState.invalidatePresenceMemo();
        }
        const presenceIds = new Set();
        if (canBatch) batching.beginStateBatch();
        try {
            for (const item of pending) {
                // Collect before dispatch: a presence handler can apply the new
                // status and then throw on a later UI step, and the dot still
                // has to be patched from the state that was applied.
                if (item.eventType === 'PRESENCE_UPDATE' && item.data && item.data.user_id != null) {
                    presenceIds.add(String(item.data.user_id));
                }
                // Isolate each frame. The whole burst is drained in one
                // microtask, so a single handler that throws (malformed
                // payload, UI module bug) used to abort the loop: every later
                // typing/unread/presence frame in the same burst was silently
                // dropped and the microtask rejected unhandled. The
                // synchronous path is already isolated per frame by
                // onMessage's try/catch; the batched path keeps the same
                // contract - every handler still runs, only the timing is
                // coalesced.
                try {
                    this.handleDispatch(item.eventType, item.data);
                } catch (err) {
                    console.error('[WebSocket] dispatch failed for', item.eventType, err);
                }
                if (batching && typeof batching.markStateDirty === 'function') {
                    batching.markStateDirty(scopeForEvent(item.eventType, item.data));
                }
            }
        } finally {
            // All handlers have run (or failed in isolation). Patch the
            // affected dots once instead of once per frame, and never rebuild
            // a message row for a status flip. A failing patch must not skip
            // the batch close below.
            if (presenceIds.size && messageState && typeof messageState.refreshMessagePresences === 'function') {
                try {
                    messageState.refreshMessagePresences(presenceIds);
                } catch (err) {
                    console.warn('[WebSocket] presence dot refresh failed:', err);
                }
            }
            if (canBatch) batching.endStateBatch();
        }
        return pending.length;
    },

    /** Test/debug helper: drop any pending burst without applying it. */
    resetEventQueue() {
        this.eventQueue = [];
        this.eventFlushScheduled = false;
        this.eventDroppedCount = 0;
    },

    getEventQueueStats() {
        return {
            pending: this.eventQueue.length,
            flushScheduled: this.eventFlushScheduled,
            dropped: this.eventDroppedCount,
            cap: this.MAX_EVENT_QUEUE,
        };
    },

    /** True when this notification id was already applied in this session. */
    isDuplicateNotification(id) {
        if (id == null) return false;
        const key = String(id);
        const seen = this.seenNotificationIds;
        if (seen.has(key)) {
            this.droppedNotificationReplays += 1;
            return true;
        }
        const cap = Math.max(1, Number(this.MAX_SEEN_NOTIFICATIONS) || 512);
        if (seen.size >= cap) {
            const oldest = seen.values().next().value;
            if (oldest !== undefined) seen.delete(oldest);
        }
        seen.add(key);
        return false;
    },

    resetNotificationDedup() {
        this.seenNotificationIds.clear();
        this.droppedNotificationReplays = 0;
    },

    getNotificationDedupStats() {
        return {
            seen: this.seenNotificationIds.size,
            dropped: this.droppedNotificationReplays,
            cap: this.MAX_SEEN_NOTIFICATIONS,
        };
    },

    /**
     * Parse a raw inbound frame, memoizing the result for byte-identical frames.
     *
     * Security invariants (kept outside the memo on purpose):
     *  - only exact raw strings are cached, and then only under a byte cap;
     *  - the cached value is the raw JSON.parse result, which is NEVER returned
     *    to a caller/handler — handleMessage always re-runs stringifySnowflakeIds
     *    to build a fresh, sanitized copy (it drops unsafe keys as it copies);
     *  - JSON.parse errors are not cached and still propagate to onMessage.
     * Direct handleMessage() callers that pass an object (tests) skip the memo.
     */
    _parseInboundFrame(rawData) {
        const isString = typeof rawData === 'string';
        const cacheable = isString && rawData.length <= this.MAX_PARSED_FRAME_CACHE_BYTES;
        if (cacheable) {
            const cached = this.parsedFrameCache.get(rawData);
            if (cached !== undefined) {
                this.parsedFrameHits += 1;
                return cached;
            }
            this.parsedFrameMisses += 1;
        }
        const parsed = isString ? JSON.parse(rawData) : rawData;
        if (cacheable) this._cacheParsedFrame(rawData, parsed);
        return parsed;
    },

    /** Insert a parsed frame into the FIFO, evicting the oldest at the cap. */
    _cacheParsedFrame(raw, parsed) {
        const cache = this.parsedFrameCache;
        const cap = Math.max(1, Number(this.MAX_PARSED_FRAME_CACHE) || 32);
        if (!cache.has(raw) && cache.size >= cap) {
            const oldest = cache.keys().next().value;
            cache.delete(oldest);
        }
        cache.set(raw, parsed);
    },

    resetParsedFrameCache() {
        this.parsedFrameCache.clear();
        this.parsedFrameHits = 0;
        this.parsedFrameMisses = 0;
    },

    getParsedFrameCacheStats() {
        return {
            entries: this.parsedFrameCache.size,
            hits: this.parsedFrameHits,
            misses: this.parsedFrameMisses,
            cap: this.MAX_PARSED_FRAME_CACHE,
            bytesCap: this.MAX_PARSED_FRAME_CACHE_BYTES,
        };
    },

    handleSecurityLogout(data) {
        console.warn('Security logout received:', data.message);

        // Disable automatic reconnect for this connection
        this.sessionId = null;
        this.disconnect();

        // Show security precaution modal
        const modal = document.createElement('div');
        modal.id = 'security-logout-modal';
        modal.className = 'modal';

        // Determine help link if features are available
        let helpLinkHtml = '';
        if (typeof PlexiAPI !== 'undefined') {
            const apiBase = PlexiAPI.baseUrl.replace(/\/api\/v1$/, '');
            // sanitizeUrl enforces the scheme allow-list but leaves literal
            // quotes in a URL host untouched (the WHATWG parser does not
            // percent-encode `"` there). A quote in the configured API base
            // could otherwise break out of the `href="${...}"` attribute and
            // install an inline handler. Escape for the attribute context too.
            const helpUrl = escapeAttribute(sanitizeUrl(`${apiBase}/docs/api/security-logout`));
            if (helpUrl) {
                helpLinkHtml = `
                    <div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--border-color); font-size: 0.9rem;">
                        <a href="${helpUrl}" target="_blank" rel="noopener noreferrer" aria-label="Learn more about why you were logged out (opens in a new tab)" style="color: var(--accent); text-decoration: none;">
                            Learn more about why you were logged out &rarr;
                        </a>
                    </div>
                `;
            }
        }

        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning modal-content-has-body">
                <div class="modal-header">
                    <h2>Security Precaution</h2>
                </div>
                <div class="modal-body">
                    <p>${escapeHtml(data.message || 'As a security precaution, you have been logged out of all devices.')}</p>
                    <p style="margin-top: 1rem;">Your session has been invalidated. You may log in again to resume access.</p>
                    ${helpLinkHtml}
                </div>
                <div class="modal-actions">
                    <button class="btn btn-primary" id="security-logout-login-btn" type="button">Go to Login</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#security-logout-login-btn')?.addEventListener('click', async () => {
            if (typeof clearCache === 'function') {
                await clearCache();
            }
            window.location.href = '/login?force_logout=1';
        });

        // Also clear local data — F7: the real credential lives in
        // sessionStorage plexichat_api_access_token (+ legacy localStorage
        // copy migrated at boot); the old plexichat-token keys are stale.
        try { sessionStorage.removeItem('plexichat_api_access_token'); } catch {}
        try { localStorage.removeItem('plexichat_api_access_token'); } catch {}
        try { localStorage.removeItem('plexichat-token'); } catch {}
        try { localStorage.removeItem('plexichat_token'); } catch {}
        try { localStorage.removeItem('plexichat_user'); } catch {}
        if (typeof PlexiAPI !== 'undefined') {
            PlexiAPI.token = null;
            PlexiAPI.accessToken = null;
        }
        try { if (globalThis.state) globalThis.state.token = null; } catch {}
    },

    handleServerStatus(data) {
        if (['shutting_down', 'maintenance', 'restarting'].includes(data.state)) {
            if (typeof showServerStatusNotice === 'function') {
                showServerStatusNotice(data);
            }
            window.showToast(data.message || 'Server is shutting down', 'warning');
        } else if (data.state === 'running' && typeof hideServerStatusNotice === 'function') {
            hideServerStatusNotice();
        }
    },

    startHeartbeat(interval) {
        this.stopHeartbeat();
        // Clamp the server-supplied cadence before it reaches the timer. See
        // safeHeartbeatInterval(): a hostile 0/NaN value would otherwise spin
        // setInterval at full speed and hammer both CPU and the gateway.
        const heartbeatMs = safeHeartbeatInterval(interval);
        this.heartbeatMs = heartbeatMs;
        this._lastHeartbeatAckAt = Date.now();
        this.heartbeatInterval = setInterval(() => {
            // Zombie-socket detection: if no HEARTBEAT_ACK has arrived within
            // two intervals, the TCP connection is likely half-open. Force a
            // reconnect instead of silently dropping sends into a dead socket.
            // Use the clamped cadence (not the raw frame value) so the check
            // stays meaningful even when the frame omitted or poisoned it.
            const now = Date.now();
            if (this._lastHeartbeatAckAt && now - this._lastHeartbeatAckAt > heartbeatMs * 2) {
                console.warn('No heartbeat ACK received - forcing reconnect');
                this.stopHeartbeat();
                this.reconnect();
                return;
            }
            this.send({ op: WS_OPCODES.HEARTBEAT, d: this.lastSequence });
        }, heartbeatMs);
    },

    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    },

    /**
     * Fetch a short-lived, single-use gateway ticket from the server.
     * SECURITY: the long-lived bearer token never leaves the page for the
     * WebSocket handshake — a `wst.*` ticket is consumed on first use and
     * expires in seconds. Falls back to the bearer token (or the legacy
     * window variable) only when the ticket endpoint is unavailable.
     */
    async getGatewayToken() {
        try {
            if (typeof PlexiAPI !== 'undefined' && typeof PlexiAPI.request === 'function') {
                const result = await PlexiAPI.request('POST', '/auth/ws-ticket', null, false);
                if (result && !result.error && result.ticket) {
                    return result.ticket;
                }
            }
        } catch (e) {
            console.warn('WS ticket request failed, falling back to bearer token:', e);
        }
        return (typeof PlexiAPI !== 'undefined' && PlexiAPI.token) || window.PLEXICHAT_TOKEN || '';
    },

    async identify() {
        // Get a gateway ticket (or fall back to the bearer token set during
        // init from login/register/2FA).
        const token = await this.getGatewayToken();
        if (!token) {
            console.warn('No auth token available for WebSocket connection - attempting refresh');
            if (typeof PlexiAPI !== 'undefined') {
                if (typeof PlexiAPI.refreshToken === 'function') {
                    PlexiAPI.refreshToken().then((result) => {
                        if (result && !result.error && result.token) {
                            console.log('Token refreshed successfully, identifying...');
                            this.identify();
                        } else {
                            console.error('Token refresh failed - cannot connect WebSocket');
                        }
                    }).catch((e) => {
                        console.error('Token refresh failed - cannot connect WebSocket:', e);
                    });
                }
            }
            return;
        }

        this.send({
            op: WS_OPCODES.IDENTIFY,
            d: {
                token: token,
                intents: 3178495,
                // = default_intents() (all non-privileged: guilds, bans,
                // emojis, integrations, webhooks, invites, voice states,
                // messages, reactions, typing, DMs) | ARTIFACTS(1<<20)
                // | SUMS(1<<21) — both non-privileged — plus the
                // explicitly requested GUILD_MEMBERS(1<<1) and
                // GUILD_PRESENCES(1<<8). Without members/presences the
                // server filters out PRESENCE_UPDATE and
                // GUILD_MEMBERS_CHUNK before they ever reach this client;
                // without artifacts/sums it drops ARTIFACT_* lifecycle
                // dispatches.
                properties: {
                    os: navigator.platform,
                    browser: 'Plexichat Web Client',
                    device: 'web'
                },
                compress: false
            }
        });
    },

    async resume() {
        const token = await this.getGatewayToken();
        if (!token || !this.sessionId) {
            console.warn('Cannot resume: missing token or session ID');
            this.identify();
            return;
        }

        this.send({
            op: WS_OPCODES.RESUME,
            d: {
                token: token,
                session_id: this.sessionId,
                // Send the last sequence we APPLIED, not merely the last one
                // we received. RESUMED carries the session's latest sequence
                // M without applying it, so after a RESUMED the received
                // cursor is ahead of the applied one; sending it would tell
                // the server to replay nothing and permanently lose every
                // event still buffered in (floor, M] if the socket drops
                // again before the replays land.
                seq: this.lastAppliedSequence || this.lastSequence || 0
            }
        });
    },

    send(data) {
        if (AppState.ws && AppState.ws.readyState === WebSocket.OPEN) {
            // Normalize every outbound id at the single funnel so a numeric
            // snowflake can never reach the wire (and the server) rounded.
            AppState.ws.send(JSON.stringify(stringifySnowflakeIds(data)));
        }
    },

    isConnected() {
        return AppState.ws && AppState.ws.readyState === WebSocket.OPEN;
    },

    updatePresence(status, customStatus = null, customEmoji = null, customStatusExpiry = null) {
        const d = { status, custom_status: customStatus, custom_emoji: customEmoji };
        if (customStatusExpiry) d.custom_status_expiry = customStatusExpiry;
        this.send({ op: WS_OPCODES.PRESENCE_UPDATE, d });
    },

    /**
     * Send typing start indicator via WebSocket
     * @param {string|number} channelId - Channel ID where user is typing
     */
    sendTypingStart(channelId) {
        this.send({
            op: WS_OPCODES.TYPING_START,
            d: { channel_id: String(channelId) }
        });
    },

    /**
     * Send typing stop indicator via WebSocket
     * @param {string|number} channelId - Channel ID where user stopped typing
     */
    sendTypingStop(channelId) {
        this.send({
            op: WS_OPCODES.TYPING_STOP,
            d: { channel_id: String(channelId) }
        });
    },

    /**
     * Subscribe this connection to an artifact's real-time fabric.
     * @param {string|number} artifactId - Artifact id to subscribe to.
     * @param {number} [baseSeq=0] - Last op seq already applied; the server
     *   replays only ops newer than this (bounded catch-up).
     */
    subscribeArtifact(artifactId, baseSeq = 0) {
        if (artifactId == null) return;
        this.send({
            op: WS_OPCODES.ARTIFACT_SUBSCRIBE,
            d: { artifact_id: String(artifactId), base_seq: Number(baseSeq) || 0 }
        });
    },

    /**
     * Unsubscribe this connection from an artifact's real-time fabric.
     * @param {string|number} artifactId - Artifact id to unsubscribe from.
     */
    unsubscribeArtifact(artifactId) {
        if (artifactId == null) return;
        this.send({
            op: WS_OPCODES.ARTIFACT_UNSUBSCRIBE,
            d: { artifact_id: String(artifactId) }
        });
    },

    /**
     * Publish a real-time artifact op to subscribers via the gateway.
     * A per-tab ``client_id`` is attached (unless the caller supplied its own)
     * so the server's ack echo can be recognized as OUR op and ignored by
     * editors instead of being re-applied as a remote edit.
     * @param {string|number} artifactId - Target artifact id.
     * @param {string} opType - Op kind, e.g. "edit".
     * @param {object} data - Op payload (content, rev, language, ...).
     */
    sendArtifactOp(artifactId, opType, data) {
        if (artifactId == null || !opType) return;
        const opPayload = Object.assign({ op_type: opType }, data || {});
        if (opPayload.client_id == null) {
            opPayload.client_id = this.clientId;
        }
        this.send({
            op: WS_OPCODES.ARTIFACT_OP,
            d: {
                // Snowflake ids exceed Number.MAX_SAFE_INTEGER — send the
                // exact string; the server parses via int(str).
                artifact_id: String(artifactId),
                op: opPayload
            }
        });
    },

    /**
     * Subscribe this connection to a PlexiSum workbook's real-time fabric.
     * @param {string|number} workbookId - Workbook id to subscribe to.
     * @param {number} [baseRevision=0] - Last revision already applied locally.
     */
    subscribeSumWorkbook(workbookId, baseRevision = 0) {
        if (workbookId == null) return;
        this.send({
            op: WS_OPCODES.SUM_SUBSCRIBE,
            d: {
                workbook_id: String(workbookId),
                base_revision: Math.max(0, Number(baseRevision) || 0)
            }
        });
    },

    /**
     * Unsubscribe this connection from a PlexiSum workbook's real-time fabric.
     * @param {string|number} workbookId - Workbook id to unsubscribe from.
     */
    unsubscribeSumWorkbook(workbookId) {
        if (workbookId == null) return;
        this.send({
            op: WS_OPCODES.SUM_UNSUBSCRIBE,
            d: { workbook_id: String(workbookId) }
        });
    },

    /**
     * Publish a PlexiSum operation envelope to subscribers via the gateway.
     * The REST apply endpoint remains authoritative; this relays the applied
     * op so other subscribers can apply it locally.
     * @param {string|number} workbookId - Target workbook id.
     * @param {object} envelope - Applied operation envelope (operation_id,
     *   operation_type, sheet_id, base_revision, result_revision, cells).
     */
    sendSumOp(workbookId, envelope) {
        if (workbookId == null || !envelope || typeof envelope !== 'object') return;
        this.send({
            op: WS_OPCODES.SUM_OP,
            d: {
                workbook_id: String(workbookId),
                op: envelope
            }
        });
    },

    onClose(event) {
        // The gateway connection that carried this session's typing events is
        // gone. TYPING_STOP frames for a typist who stopped while we were
        // disconnected can no longer arrive, and typing is not replayed on
        // RESUME, so every indicator is unverifiable now. Drop them instead
        // of leaving the 7s expiry timers (throttled in a hidden tab) to
        // repaint a stale "X is typing" after the reconnect. Only the live
        // socket's close owns this state: a stale socket closing after a
        // reconnect must not wipe the new connection's indicators.
        if (!AppState.ws || event?.target === AppState.ws) {
            window.MessageState?.clearAllTypingState?.();
        }
        // An intentional disconnect() must not be treated as a dropped
        // connection. Without this guard the close event fired by
        // disconnect() still reached scheduleReconnect() below, so a logout
        // (which disconnects, then nulls the session) queued a reconnect that
        // came back up unauthenticated.
        if (this._intentionalDisconnect) {
            this._intentionalDisconnect = false;
            // Only silence the connection we are actually closing. reconnect()
            // swaps AppState.ws for a fresh socket before this stale close
            // arrives, and stopping the heartbeat then would kill the new
            // connection's keepalive. disconnect() has already stopped it.
            if (event?.target === AppState.ws) {
                this.stopHeartbeat();
            }
            return;
        }
        // Don't log or show errors if tab is hidden - this is expected behavior
        if (!this.isTabHidden) {
            console.log('WebSocket closed:', event.code, event.reason);
        }
        this.stopHeartbeat();

        // Artifact subscriptions are cleaned up server-side by the
        // ArtifactSubscriptionRegistry when it detects this connection drop.
        // No local cleanup is required.

        // Notify app that WS is disconnected (resumes polling)
        if (typeof onWebSocketStateChange === 'function') {
            onWebSocketStateChange(false);
        }

        // Don't try to reconnect if tab is hidden
        if (this.isTabHidden) {
            return;
        }

        // Non-reconnectable codes that require user action
        const nonReconnectCodes = [4004, 4010, 4011, 4012, 4013, 4014, 4015];
        // Resumable codes where we can try to resume the session
        const resumableCodes = [4000, 4001, 4002, 4003, 4005, 4007, 4008, 4009];

        if (nonReconnectCodes.includes(event.code)) {
            if (event.code === 4015) {
                window.showToast('Client version outdated. Please refresh the page.', 'error');
            } else if (event.code === 4004) {
                window.showToast('Authentication failed. Redirecting to login...', 'error');
                // Clear session and redirect after a short delay
                this.sessionId = null;
                setTimeout(() => {
                    if (typeof handleAuthFailure === 'function') {
                        handleAuthFailure('WebSocket auth failed (code 4004)');
                    } else {
                        window.location.href = '/login?force_logout=1';
                    }
                }, 1000);
                return; // Don't try to reconnect
            }
            // Clear session on other auth failures
            if (event.code === 4004) {
                this.sessionId = null;
            }
        } else if (resumableCodes.includes(event.code) && this.sessionId) {
            // Try to resume session
            this.canResume = true;
            this.scheduleReconnect();
        } else {
            this.scheduleReconnect();
        }
    },

    onError(error) {
        // Don't log errors if tab is hidden - this is expected when tab is unloaded
        if (this.isTabHidden) {
            return;
        }

        console.error('WebSocket error:', error);

        // Only show the certificate warning modal after several consecutive failures.
        // Firefox sometimes reports transient "can't establish connection" errors on
        // the initial attempt that subsequently auto-reconnect successfully.  Showing
        // a modal on the first failure is overly aggressive and confusing.
        if (
            this.url
            && this.url.startsWith('wss://')
            && AppState.wsReconnectAttempts >= 3
            && !this.isConnected()
            && !this._certWarningShown
        ) {
            this._certWarningShown = true;
            const serverUrl = this.url.replace('wss://', 'https://').replace('/gateway', '');
            this.showCertificateWarning(serverUrl);
        }
    },

    showCertificateWarning(serverUrl) {
        // Check if warning already shown
        if (document.getElementById('cert-warning-modal')) return;

        const modal = document.createElement('div');
        modal.id = 'cert-warning-modal';
        modal.className = 'modal';
        // Same attribute-context hardening as the security-logout help link:
        // the server URL is gateway/config derived and can carry a quote that
        // survives sanitizeUrl, so escape it before it enters href="...".
        const docsUrl = escapeAttribute(sanitizeUrl(`${serverUrl}/docs`));
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning modal-content-has-body">
                <div class="modal-header">
                    <h2><i class="ph ph-warning"></i> Connection Issue</h2>
                </div>
                <div class="modal-body">
                    <p>Unable to establish a secure WebSocket connection.</p>
                    <p>If the server uses a self-signed certificate, you need to accept it first:</p>
                    <ol style="text-align: left; margin: 1rem 0;">
                        <li>Click the button below to open the server in a new tab</li>
                        <li>Accept the certificate warning in your browser</li>
                        <li>Close that tab and refresh this page</li>
                    </ol>
                </div>
                <div class="modal-actions">
                    ${docsUrl ? `<a href="${docsUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open Server</a>` : ''}
                    <button class="btn btn-secondary" id="cert-warning-dismiss-btn" type="button">Dismiss</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('#cert-warning-dismiss-btn')?.addEventListener('click', () => modal.remove());
    },

    scheduleReconnect() {
        if (this.reconnectTimeout) return;

        AppState.wsReconnectAttempts++;
        // Add jitter to prevent thundering herd
        const jitter = Math.random() * 1000;
        const delay = Math.min(1000 * Math.pow(2, AppState.wsReconnectAttempts), 30000) + jitter;

        console.log(`Reconnecting in ${Math.round(delay)}ms (attempt ${AppState.wsReconnectAttempts})`);

        this.reconnectTimeout = setTimeout(() => {
            this.reconnectTimeout = null;
            // Re-check state at fire time, not just at schedule time. The tab
            // can be re-shown, or a fresh socket can already be live (e.g. the
            // visibility handler raced us), and opening a second socket would
            // orphan the first and double every inbound event. This callback
            // also fires after a disconnect(), so honour that too.
            if (this._intentionalDisconnect || this.isTabHidden) return;
            if (this.isConnected()) return;
            this.connect();
        }, delay);
    },

    reconnect() {
        if (AppState.ws) {
            this._intentionalDisconnect = true;
            AppState.ws.close();
        }
        this.connect();
    },

    /**
     * Account-switch seam (app/lifecycle.js#clearInMemoryUserState). The
     * reconnect bookkeeping below belongs to the identity that opened the
     * connection: a retry queued and a backoff counter accrued for the
     * previous account must not carry into the next one. Left in place, the
     * queued retry fires under the new credentials while still advertising the
     * old resumable session (HELLO -> RESUME for a session that is not ours),
     * and the new account's first retry inherits the old exponential backoff
     * (up to 30s). Drop them so the next connection starts from a clean
     * IDENTIFY with a fresh backoff. The live socket is intentionally left
     * alone: this governs the next connection, not the current one.
     */
    resetForAccountSwitch() {
        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }
        AppState.wsReconnectAttempts = 0;
        this.sessionId = null;
        this.canResume = false;
    },

    disconnect() {
        // Set BEFORE closing so the resulting close event is recognised as
        // intentional and does not schedule a reconnect.
        this._intentionalDisconnect = true;
        // A later tab-show must not resume a connection the user just left:
        // the close event resets _intentionalDisconnect, so clear the
        // visibility resume flags here while the intent is still known.
        this.wasConnectedBeforeHide = false;
        this.reconnectPendingBeforeHide = false;
        this.stopHeartbeat();
        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }
        if (AppState.ws) {
            AppState.ws.close();
            AppState.ws = null;
        }
    }
};

// Expose to window for cross-chunk access (Vite ESM isolation)
window.WS_OPCODES = WS_OPCODES;
window.WebSocketManager = WebSocketManager;