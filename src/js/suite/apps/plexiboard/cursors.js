/**
 * PlexiBoard realtime cursor layer.
 *
 * Remote cursors are ephemeral presence data: a collaborator id, a display
 * name, a world-space position and an optional rectangular selection. They are
 * projected through the canvas viewport for rendering, never stored as board
 * content. A small derived connection-quality model turns raw latency/loss
 * numbers into a stable, announced indicator.
 *
 * User-supplied names are only ever written with `textContent`, so a malicious
 * presence payload cannot inject markup.
 */

import { el } from './dom.js';
import { normalizeConnection } from './presence.js';
import { worldToScreen } from './canvas.js';

/** Stable, high-contrast colors assigned by collaborator id. */
export const CURSOR_COLORS = Object.freeze([
    '#b78bff', '#29d99b', '#36c5ff', '#ffd166', '#ff7b9c', '#7bdff2', '#ffa94d', '#a0e57c',
]);

const MAX_CURSORS = 50;
const DEFAULT_MAX_AGE_MS = 15_000;

/** Deterministic color for an id (same collaborator always gets the same color). */
export function cursorColorFor(id) {
    const text = String(id ?? '');
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return CURSOR_COLORS[hash % CURSOR_COLORS.length];
}

/**
 * Resolve a cursor color to a validated hex string. Used both when normalizing
 * presence payloads and again at render time, so even a caller that invokes a
 * render helper with raw/untrusted data cannot inject arbitrary CSS values
 * through the `--cursor-color` custom property.
 */
function safeCursorColor(value, id) {
    const text = String(value ?? '');
    return /^#[0-9a-f]{3,8}$/i.test(text) ? text : cursorColorFor(id);
}

function finite(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

/**
 * Normalize one raw cursor payload. Returns null for rows with no usable id.
 * @returns {{id:string, name:string, color:string, x:number, y:number, selection:Object|null, lastSeen:number, isSelf:boolean}|null}
 */
export function normalizeCursor(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = raw.userId ?? raw.user_id ?? raw.id ?? raw.clientId ?? raw.client_id;
    if (id === null || id === undefined || id === '') return null;
    const name = String(raw.name || raw.username || raw.display_name || 'Guest').trim().slice(0, 60) || 'Guest';
    const color = safeCursorColor(raw.color, id);
    const selection = raw.selection && typeof raw.selection === 'object' ? {
        x: finite(raw.selection.x),
        y: finite(raw.selection.y),
        width: Math.max(0, finite(raw.selection.width)),
        height: Math.max(0, finite(raw.selection.height)),
    } : null;
    return {
        id: String(id),
        name,
        color,
        x: finite(raw.x),
        y: finite(raw.y),
        selection,
        lastSeen: finite(raw.lastSeen ?? raw.last_seen ?? raw.ts, Date.now()),
        isSelf: Boolean(raw.is_self || raw.self || raw.isSelf),
    };
}

/**
 * Normalize a cursor list, dropping invalid rows, de-duplicating by user id
 * (newest event wins) and bounding the total number of remote pointers.
 */
export function normalizeCursors(list, max = MAX_CURSORS) {
    const limit = Math.max(1, Math.min(MAX_CURSORS, Math.floor(finite(max, MAX_CURSORS))));
    const byId = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
        const cursor = normalizeCursor(raw);
        if (!cursor) continue;
        const previous = byId.get(cursor.id);
        if (!previous || cursor.lastSeen >= previous.lastSeen) byId.set(cursor.id, cursor);
    }
    return [...byId.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, limit);
}

/** Drop cursors that have not sent an update within `maxAge` milliseconds. */
export function pruneStaleCursors(cursors, now = Date.now(), maxAge = DEFAULT_MAX_AGE_MS) {
    const cutoff = finite(now, Date.now()) - Math.max(0, finite(maxAge, DEFAULT_MAX_AGE_MS));
    return (Array.isArray(cursors) ? cursors : []).filter((cursor) => finite(cursor?.lastSeen) >= cutoff);
}

const QUALITY_LABELS = { good: 'Good connection', fair: 'Fair connection', poor: 'Poor connection', offline: 'Offline' };

/**
 * Derive a stable connection-quality level from connection state and network
 * measurements. Latency is in ms, loss is a 0..1 ratio, jitter is in ms.
 */
export function connectionQuality({ connection = 'offline', latencyMs = 0, loss = 0, jitterMs = 0 } = {}) {
    const state = normalizeConnection(connection);
    if (state === 'offline') return { level: 'offline', label: QUALITY_LABELS.offline, score: 0 };
    const latency = Math.max(0, finite(latencyMs));
    const lossRatio = Math.min(1, Math.max(0, finite(loss)));
    const jitter = Math.max(0, finite(jitterMs));
    const score = Math.max(0, Math.min(100, Math.round(100 - latency / 4 - lossRatio * 120 - jitter / 2)));
    const level = state === 'reconnecting' || latency >= 250 || lossRatio >= 0.05 || score < 40
        ? 'poor'
        : (latency >= 120 || lossRatio >= 0.01 || score < 70 ? 'fair' : 'good');
    return { level, label: QUALITY_LABELS[level], score };
}

/** Render the connection-quality badge with a polite live region. */
export function renderConnectionQuality(model = connectionQuality()) {
    const root = el('span', 'plexiboard-quality');
    root.dataset.quality = model.level;
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.setAttribute('aria-label', `${model.label} (${model.score}%)`);
    const dot = el('span', 'plexiboard-quality-dot');
    dot.setAttribute('aria-hidden', 'true');
    root.append(dot, document.createTextNode(` ${model.label}`));
    return root;
}

/** Update a rendered quality badge in place. */
export function updateConnectionQuality(root, model) {
    if (!root || !model) return;
    root.dataset.quality = model.level;
    root.setAttribute('aria-label', `${model.label} (${model.score}%)`);
    if (root.lastChild) root.lastChild.textContent = ` ${model.label}`;
}

/** Render a single named pointer plus its optional selection rectangle. */
export function renderNamedCursor(cursor, viewport) {
    const point = worldToScreen(viewport, { x: cursor.x, y: cursor.y });
    const root = el('div', 'plexiboard-named-cursor');
    root.dataset.cursorId = cursor.id;
    root.style.left = `${point.x}px`;
    root.style.top = `${point.y}px`;
    root.style.setProperty('--cursor-color', safeCursorColor(cursor.color, cursor.id));
    const pointer = el('span', 'plexiboard-cursor-pointer');
    pointer.setAttribute('aria-hidden', 'true');
    const name = el('span', 'plexiboard-cursor-name', cursor.name);
    name.setAttribute('aria-hidden', 'true');
    root.append(pointer, name);
    root.setAttribute('aria-label', `${cursor.name}'s cursor`);
    if (!cursor.isSelf) root.setAttribute('aria-hidden', 'true');
    if (cursor.selection && (cursor.selection.width > 0 || cursor.selection.height > 0)) {
        const selPoint = worldToScreen(viewport, { x: cursor.selection.x, y: cursor.selection.y });
        const highlight = el('div', 'plexiboard-selection-highlight');
        highlight.style.left = `${selPoint.x}px`;
        highlight.style.top = `${selPoint.y}px`;
        highlight.style.width = `${cursor.selection.width * viewport.zoom}px`;
        highlight.style.height = `${cursor.selection.height * viewport.zoom}px`;
        highlight.style.setProperty('--cursor-color', safeCursorColor(cursor.color, cursor.id));
        highlight.setAttribute('aria-hidden', 'true');
        root.appendChild(highlight);
    }
    return root;
}

/**
 * Render the full remote cursor layer on top of the canvas content. The layer
 * is decorative to assistive tech (presence is announced elsewhere), so every
 * pointer is aria-hidden; the named labels remain visible to sighted users.
 */
export function renderRemoteCursors({ cursors = [], viewport, quality } = {}) {
    const root = el('div', 'plexiboard-cursors-layer');
    root.setAttribute('aria-hidden', 'true');
    const people = normalizeCursors(cursors);
    for (const cursor of people) root.appendChild(renderNamedCursor(cursor, viewport));
    if (quality) root.appendChild(renderConnectionQuality(quality));
    return root;
}

/**
 * Project all cursors through a new viewport in place, avoiding a full layer
 * re-render on every pan/zoom frame.
 */
export function updateCursorPositions(root, { cursors = [], viewport } = {}) {
    if (!root) return;
    const byId = new Map();
    for (const node of root.children || []) {
        if (node.dataset?.cursorId) byId.set(node.dataset.cursorId, node);
    }
    // This runs on every pan/zoom frame: bound, de-duplicate and fully normalize
    // the raw presence list first, so an oversized or malformed feed cannot make
    // the hot path do unbounded work or carry unvalidated values forward.
    const zoom = positiveZoom(viewport);
    for (const cursor of normalizeCursors(cursors)) {
        const node = byId.get(cursor.id);
        if (!node) continue;
        const point = worldToScreen(viewport, { x: cursor.x, y: cursor.y });
        node.style.left = `${point.x}px`;
        node.style.top = `${point.y}px`;
        node.style.setProperty('--cursor-color', safeCursorColor(cursor.color, cursor.id));
        const highlight = node.querySelector('.plexiboard-selection-highlight');
        if (highlight && cursor.selection) {
            const sel = worldToScreen(viewport, { x: cursor.selection.x, y: cursor.selection.y });
            highlight.style.left = `${sel.x}px`;
            highlight.style.top = `${sel.y}px`;
            highlight.style.width = `${cursor.selection.width * zoom}px`;
            highlight.style.height = `${cursor.selection.height * zoom}px`;
            highlight.style.setProperty('--cursor-color', safeCursorColor(cursor.color, cursor.id));
        }
    }
}

/** Zoom factor used to scale selection rectangles during in-place updates. */
function positiveZoom(viewport) {
    const number = Number(viewport?.zoom);
    return Number.isFinite(number) && number > 0 ? number : 1;
}
