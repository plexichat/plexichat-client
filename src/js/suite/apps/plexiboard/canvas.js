/**
 * PlexiBoard canvas viewport: pan/zoom transforms, grid snapping and the canvas
 * chrome (zoom readout, zoom buttons, grid toggle).
 *
 * All coordinate math is pure and lives in `screenToWorld`, `worldToScreen`,
 * `panBy`, `zoomAt` and `snapToGrid`, so the viewport can be unit-tested without
 * a browser. The render/interaction helpers only read a viewport and report
 * changes through callbacks; they never mutate imported state.
 */

import { el, icon } from './dom.js';

/** @typedef {{x:number, y:number, zoom:number, minZoom:number, maxZoom:number, gridSize:number, snap:boolean}} Viewport */

export const DEFAULT_MIN_ZOOM = 0.1;
export const DEFAULT_MAX_ZOOM = 8;
export const DEFAULT_GRID_SIZE = 20;

/** Return a bounded, fully-populated viewport. */
export function createViewport(options = {}) {
    const minZoom = positiveNumber(options.minZoom, DEFAULT_MIN_ZOOM);
    const maxZoom = positiveNumber(options.maxZoom, DEFAULT_MAX_ZOOM);
    const zoom = clampZoom({ minZoom, maxZoom }, options.zoom ?? 1);
    return {
        x: finiteNumber(options.x, 0),
        y: finiteNumber(options.y, 0),
        zoom,
        minZoom,
        maxZoom: Math.max(maxZoom, minZoom),
        gridSize: positiveNumber(options.gridSize, DEFAULT_GRID_SIZE),
        snap: Boolean(options.snap),
    };
}

function finiteNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function positiveNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
}

/** Bound a zoom factor to the viewport's configured range. */
export function clampZoom(viewport, zoom) {
    const min = positiveNumber(viewport?.minZoom, DEFAULT_MIN_ZOOM);
    const max = Math.max(positiveNumber(viewport?.maxZoom, DEFAULT_MAX_ZOOM), min);
    const value = finiteNumber(zoom, 1);
    return Math.min(max, Math.max(min, value));
}

/** Convert a screen-space point to world space. */
export function screenToWorld(viewport, point = { x: 0, y: 0 }) {
    const zoom = positiveNumber(viewport?.zoom, 1);
    return {
        x: (finiteNumber(point.x, 0) - finiteNumber(viewport?.x, 0)) / zoom,
        y: (finiteNumber(point.y, 0) - finiteNumber(viewport?.y, 0)) / zoom,
    };
}

/** Convert a world-space point to screen space. */
export function worldToScreen(viewport, point = { x: 0, y: 0 }) {
    const zoom = positiveNumber(viewport?.zoom, 1);
    return {
        x: finiteNumber(point.x, 0) * zoom + finiteNumber(viewport?.x, 0),
        y: finiteNumber(point.y, 0) * zoom + finiteNumber(viewport?.y, 0),
    };
}

/** Translate the viewport by a screen-space delta. */
export function panBy(viewport, dx = 0, dy = 0) {
    return {
        ...viewport,
        x: finiteNumber(viewport?.x, 0) + finiteNumber(dx, 0),
        y: finiteNumber(viewport?.y, 0) + finiteNumber(dy, 0),
    };
}

/**
 * Zoom by a multiplicative factor while keeping the world point under the
 * given screen point anchored (the standard "zoom toward the cursor" rule).
 */
export function zoomAt(viewport, factor, screenPoint = { x: 0, y: 0 }) {
    const nextZoom = clampZoom(viewport, finiteNumber(viewport?.zoom, 1) * positiveNumber(factor, 1));
    const world = screenToWorld(viewport, screenPoint);
    return {
        ...viewport,
        zoom: nextZoom,
        x: finiteNumber(screenPoint.x, 0) - world.x * nextZoom,
        y: finiteNumber(screenPoint.y, 0) - world.y * nextZoom,
    };
}

/** Zoom to an absolute scale around a screen point. */
export function zoomTo(viewport, targetZoom, screenPoint) {
    const target = clampZoom(viewport, targetZoom);
    return zoomAt(viewport, target / finiteNumber(viewport?.zoom, 1), screenPoint);
}

/** Center the viewport back to the origin at 1x (optionally preserving snap). */
export function resetViewport(viewport = {}) {
    return createViewport({ ...viewport, x: 0, y: 0, zoom: 1 });
}

/** Snap a world point to the grid when snapping is enabled. */
export function snapToGrid(viewport, worldPoint = { x: 0, y: 0 }) {
    const grid = positiveNumber(viewport?.gridSize, 0);
    if (!viewport?.snap || !grid) return { x: finiteNumber(worldPoint.x, 0), y: finiteNumber(worldPoint.y, 0) };
    return {
        x: Math.round(finiteNumber(worldPoint.x, 0) / grid) * grid,
        y: Math.round(finiteNumber(worldPoint.y, 0) / grid) * grid,
    };
}

/** Snap a screen point through world space so snapping respects zoom/pan. */
export function snapScreenPoint(viewport, screenPoint) {
    return worldToScreen(viewport, snapToGrid(viewport, screenToWorld(viewport, screenPoint)));
}

/** Toggle grid snapping without losing the current transform. */
export function toggleSnap(viewport) {
    return { ...viewport, snap: !viewport?.snap };
}

/** Human-readable zoom percentage. */
export function formatZoom(zoom) {
    return `${Math.round(finiteNumber(zoom, 1) * 100)}%`;
}

/**
 * Render the zoom/grid controls. Each button reports through a callback so the
 * caller owns the viewport and decides how to apply the returned transform.
 */
export function renderZoomControls({
    viewport = createViewport(),
    onZoomIn,
    onZoomOut,
    onReset,
    onToggleSnap,
} = {}) {
    const root = el('div', 'plexiboard-zoom-controls');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Canvas zoom and grid');

    const fire = (handler, value) => { if (typeof handler === 'function') handler(value); };
    const make = (label, iconName, className, handler) => {
        const button = el('button', `plexiboard-zoom-btn ${className}`);
        button.type = 'button';
        button.title = label;
        button.setAttribute('aria-label', label);
        button.append(icon(iconName));
        button.addEventListener('click', () => fire(handler));
        return button;
    };

    root.appendChild(make('Zoom out', 'minus', 'plexiboard-zoom-out', onZoomOut));
    const readout = el('output', 'plexiboard-zoom-readout', formatZoom(viewport.zoom));
    readout.setAttribute('aria-label', 'Zoom level');
    root.appendChild(readout);
    root.appendChild(make('Zoom in', 'plus', 'plexiboard-zoom-in', onZoomIn));
    root.appendChild(make('Reset view', 'crosshair', 'plexiboard-zoom-reset', onReset));

    const snap = make('Toggle grid snapping', 'grid-four', 'plexiboard-grid-toggle', onToggleSnap);
    snap.setAttribute('aria-pressed', String(Boolean(viewport.snap)));
    snap.classList.toggle('is-active', Boolean(viewport.snap));
    root.appendChild(snap);
    return root;
}

/**
 * Render a viewport host. Canvas content is placed in an inner layer that is
 * transformed by the viewport; a separate grid layer supplies the dot grid.
 */
export function renderCanvasViewport({ viewport = createViewport(), children = [], showGrid = true } = {}) {
    const root = el('div', 'plexiboard-canvas-viewport');
    root.classList.toggle('has-grid', Boolean(showGrid));

    const grid = el('div', 'plexiboard-grid-layer');
    grid.setAttribute('aria-hidden', 'true');
    root.appendChild(grid);

    const content = el('div', 'plexiboard-canvas-content');
    for (const child of children) {
        if (child) content.appendChild(child);
    }
    root.appendChild(content);
    updateCanvasViewport(root, viewport);
    return root;
}

/** Apply a viewport to an existing canvas host without rebuilding content. */
export function updateCanvasViewport(root, viewport) {
    if (!root || !viewport) return;
    const zoom = positiveNumber(viewport.zoom, 1);
    root.style.setProperty('--board-scale', String(zoom));
    root.style.setProperty('--board-grid-size', `${positiveNumber(viewport.gridSize, DEFAULT_GRID_SIZE)}px`);
    root.dataset.gridSnap = String(Boolean(viewport.snap));

    const content = root.querySelector('.plexiboard-canvas-content');
    if (content) {
        content.style.transform = `translate(${finiteNumber(viewport.x, 0)}px, ${finiteNumber(viewport.y, 0)}px) scale(${zoom})`;
    }
    const grid = root.querySelector('.plexiboard-grid-layer');
    if (grid) {
        grid.style.backgroundPosition = `${finiteNumber(viewport.x, 0)}px ${finiteNumber(viewport.y, 0)}px`;
        grid.style.backgroundSize = `${positiveNumber(viewport.gridSize, DEFAULT_GRID_SIZE) * zoom}px ${positiveNumber(viewport.gridSize, DEFAULT_GRID_SIZE) * zoom}px`;
    }
    const readout = root.querySelector('.plexiboard-zoom-readout');
    if (readout) readout.textContent = formatZoom(zoom);
    const toggle = root.querySelector('.plexiboard-grid-toggle');
    if (toggle) {
        toggle.setAttribute('aria-pressed', String(Boolean(viewport.snap)));
        toggle.classList.toggle('is-active', Boolean(viewport.snap));
    }
}

/**
 * Attach wheel-zoom and drag-to-pan to a canvas host. `getViewport` supplies
 * the current viewport and `onViewportChange` receives each new one; the
 * caller remains the single source of truth. Returns a detach function.
 *
 * @param {EventTarget} target
 * @param {{getViewport: Function, onViewportChange: Function, isPanTool?: Function, isReadOnly?: Function}} handlers
 * @returns {() => void}
 */
export function attachCanvasInteractions(target, { getViewport, onViewportChange, isPanTool, isReadOnly } = {}) {
    const current = () => (typeof getViewport === 'function' ? getViewport() : createViewport());
    const emit = (next) => { if (typeof onViewportChange === 'function') onViewportChange(next); };
    const editable = () => !(typeof isReadOnly === 'function' && isReadOnly());

    const onWheel = (event) => {
        if (!editable()) return false;
        const point = canvasPoint(target, event);
        const factor = Math.exp(-finiteNumber(event.deltaY, 0) * 0.0015);
        emit(zoomAt(current(), factor, point));
        event.preventDefault?.();
        return true;
    };

    let drag = null;
    const onPointerDown = (event) => {
        if (!editable()) return;
        const panMode = (typeof isPanTool === 'function' && isPanTool())
            || event.button === 1
            || event.shiftKey;
        if (!panMode) return;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        target.setPointerCapture?.(event.pointerId);
    };
    const onPointerMove = (event) => {
        if (!drag || (event.pointerId !== undefined && drag.id !== event.pointerId)) return;
        emit(panBy(current(), event.clientX - drag.x, event.clientY - drag.y));
        drag.x = event.clientX;
        drag.y = event.clientY;
    };
    const onPointerUp = (event) => {
        if (!drag) return;
        target.releasePointerCapture?.(drag.id);
        if (event.pointerId === undefined || drag.id === event.pointerId) drag = null;
    };

    target?.addEventListener?.('wheel', onWheel, { passive: false });
    target?.addEventListener?.('pointerdown', onPointerDown);
    target?.addEventListener?.('pointermove', onPointerMove);
    target?.addEventListener?.('pointerup', onPointerUp);
    target?.addEventListener?.('pointercancel', onPointerUp);
    return () => {
        target?.removeEventListener?.('wheel', onWheel);
        target?.removeEventListener?.('pointerdown', onPointerDown);
        target?.removeEventListener?.('pointermove', onPointerMove);
        target?.removeEventListener?.('pointerup', onPointerUp);
        target?.removeEventListener?.('pointercancel', onPointerUp);
    };
}

function canvasPoint(target, event) {
    const rect = target?.getBoundingClientRect?.();
    return {
        x: finiteNumber(event.clientX, 0) - finiteNumber(rect?.left, 0),
        y: finiteNumber(event.clientY, 0) - finiteNumber(rect?.top, 0),
    };
}
