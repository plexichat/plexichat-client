/**
 * PlexiBoard canvas viewport: pan/zoom coordinate math, grid snapping that
 * respects the current transform, and the rendered zoom/grid controls.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    clampZoom,
    createViewport,
    formatZoom,
    panBy,
    renderCanvasViewport,
    renderZoomControls,
    resetViewport,
    screenToWorld,
    snapScreenPoint,
    snapToGrid,
    toggleSnap,
    updateCanvasViewport,
    worldToScreen,
    zoomAt,
    zoomTo,
} = await import('../../src/js/suite/apps/plexiboard/canvas.js');

test('createViewport bounds zoom and keeps a usable configuration', () => {
    assert.deepEqual(
        { x: createViewport().x, y: createViewport().y, zoom: createViewport().zoom },
        { x: 0, y: 0, zoom: 1 },
    );
    assert.equal(createViewport({ zoom: 999, maxZoom: 4 }).zoom, 4);
    assert.equal(createViewport({ zoom: -5, minZoom: 0.5 }).zoom, 0.5);
    assert.equal(createViewport({ zoom: 'garbage' }).zoom, 1);
    assert.equal(clampZoom({ minZoom: 0.5, maxZoom: 2 }, 10), 2);
    assert.equal(clampZoom({ minZoom: 0.5, maxZoom: 2 }, 0.01), 0.5);
});

test('screen/world conversion round-trips through pan and zoom', () => {
    const viewport = createViewport({ x: -80, y: 40, zoom: 2 });
    const world = { x: 120, y: -35 };
    const screen = worldToScreen(viewport, world);
    assert.deepEqual(screenToWorld(viewport, screen), world);
    const panned = panBy(viewport, 25, -10);
    assert.deepEqual({ x: panned.x, y: panned.y }, { x: -55, y: 30 });
});

test('zoomAt keeps the world point under the cursor anchored', () => {
    const viewport = createViewport({ zoom: 1, x: 0, y: 0 });
    const cursor = { x: 200, y: 100 };
    const before = screenToWorld(viewport, cursor);
    const zoomed = zoomAt(viewport, 2, cursor);
    assert.equal(zoomed.zoom, 2);
    const after = screenToWorld(zoomed, cursor);
    assert.ok(Math.abs(after.x - before.x) < 1e-9);
    assert.ok(Math.abs(after.y - before.y) < 1e-9);

    const target = zoomTo(viewport, 3, cursor);
    assert.equal(target.zoom, 3);
    assert.deepEqual(
        { x: Math.round(screenToWorld(target, cursor).x), y: Math.round(screenToWorld(target, cursor).y) },
        { x: Math.round(before.x), y: Math.round(before.y) },
    );
    assert.equal(clampZoom(viewport, 100), 8, 'default max zoom is 8');
});

test('grid snapping works in world space and respects the transform', () => {
    const base = createViewport({ gridSize: 20, x: 0, y: 0, zoom: 1, snap: true });
    assert.deepEqual(snapToGrid(base, { x: 47, y: -32 }), { x: 40, y: -40 });
    assert.deepEqual(snapToGrid(toggleSnap(base), { x: 47, y: -32 }), { x: 47, y: -32 });
    assert.equal(toggleSnap(base).snap, false, 'toggling a snapping viewport disables snap');

    const zoomed = createViewport({ gridSize: 20, x: 0, y: 0, zoom: 2, snap: true });
    // world (47,-32) -> screen (94,-64) -> snapped world (40,-40) -> screen (80,-80)
    assert.deepEqual(snapScreenPoint(zoomed, { x: 94, y: -64 }), { x: 80, y: -80 });
    assert.deepEqual(resetViewport(zoomed).snap, true, 'reset preserves snapping preference');
    assert.equal(resetViewport(zoomed).zoom, 1);
    assert.equal(formatZoom(1.256), '126%');
});

test('rendered canvas and controls reflect viewport state and fire callbacks', () => {
    let zoomedIn = 0;
    let toggled = 0;
    const controls = renderZoomControls({
        viewport: createViewport({ zoom: 1.5, snap: false }),
        onZoomIn: () => { zoomedIn += 1; },
        onToggleSnap: () => { toggled += 1; },
    });
    assert.equal(controls.querySelector('.plexiboard-zoom-readout').textContent, '150%');
    assert.equal(controls.querySelector('.plexiboard-grid-toggle').getAttribute('aria-pressed'), 'false');
    controls.querySelector('.plexiboard-zoom-in').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    controls.querySelector('.plexiboard-grid-toggle').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(zoomedIn, 1);
    assert.equal(toggled, 1);

    const child = document.createElement('span');
    const root = renderCanvasViewport({ viewport: createViewport({ x: 10, y: -20, zoom: 2, snap: true }), children: [child] });
    assert.equal(root.querySelector('.plexiboard-canvas-content').firstChild, child);
    assert.equal(root.dataset.gridSnap, 'true');
    assert.match(root.querySelector('.plexiboard-canvas-content').style.transform, /scale\(2\)/);
    updateCanvasViewport(root, createViewport({ x: 0, y: 0, zoom: 1, snap: false }));
    assert.equal(root.dataset.gridSnap, 'false');
    assert.match(root.querySelector('.plexiboard-canvas-content').style.transform, /scale\(1\)/);
});
