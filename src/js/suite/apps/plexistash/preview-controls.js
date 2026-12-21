/**
 * PlexiStash preview controls: zoom, rotation, fullscreen and file navigation.
 *
 * Kept independent of the viewer DOM so the math, the shortcut map and the
 * toolbar can be unit tested. The transformer applies a CSS transform to a
 * single stage element; the caller decides what is inside that stage (image,
 * PDF, text, video). Navigation is callback-driven so the same toolbar serves
 * the viewer dialog and any future inline preview surface.
 */

import { isEditableTarget } from '../../../app/shortcut-guard.js';

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;
export const ZOOM_STEP = 0.25;

/** Keyboard shortcuts understood by the preview surface (single-key, no mods). */
export const PREVIEW_SHORTCUTS = Object.freeze({
    '+': 'zoom-in',
    '=': 'zoom-in',
    '-': 'zoom-out',
    '_': 'zoom-out',
    '0': 'reset',
    q: 'rotate-left',
    e: 'rotate-right',
    r: 'rotate-right',
    f: 'fullscreen',
    '[': 'previous',
    ArrowLeft: 'previous',
    ']': 'next',
    ArrowRight: 'next',
});

/**
 * Pure keyboard resolution: map a key event descriptor to a preview action.
 * Modifier-driven combinations (Ctrl/Meta/Alt) are ignored so browser and
 * screen-reader shortcuts keep working.
 *
 * @param {{key?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean}} event
 * @returns {string|null}
 */
export function resolvePreviewShortcut(event = {}) {
    if (event.ctrlKey || event.metaKey || event.altKey) return null;
    if (isEditableTarget(event.target)) return null;
    const raw = String(event.key ?? '');
    if (Object.prototype.hasOwnProperty.call(PREVIEW_SHORTCUTS, raw)) {
        return PREVIEW_SHORTCUTS[raw];
    }
    // Single-letter shortcuts are case-insensitive; arrow/symbol keys are not.
    if (raw.length === 1) return PREVIEW_SHORTCUTS[raw.toLowerCase()] || null;
    return null;
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

/**
 * Create a pure zoom/rotation state machine.
 * @param {{min?: number, max?: number, step?: number}} [options]
 */
export function createTransformState({ min = MIN_ZOOM, max = MAX_ZOOM, step = ZOOM_STEP } = {}) {
    let zoom = 1;
    let rotation = 0;
    const low = Number(min) > 0 ? Number(min) : MIN_ZOOM;
    const high = Number(max) > low ? Number(max) : MAX_ZOOM;
    const increment = Number(step) > 0 ? Number(step) : ZOOM_STEP;

    return {
        get zoom() { return zoom; },
        get rotation() { return rotation; },
        zoomIn() {
            zoom = clamp(Math.round((zoom + increment) * 100) / 100, low, high);
            return zoom;
        },
        zoomOut() {
            zoom = clamp(Math.round((zoom - increment) * 100) / 100, low, high);
            return zoom;
        },
        setZoom(value) {
            const parsed = Number(value);
            zoom = Number.isFinite(parsed) ? clamp(Math.round(parsed * 100) / 100, low, high) : 1;
            return zoom;
        },
        rotateLeft() {
            rotation = (rotation + 270) % 360;
            return rotation;
        },
        rotateRight() {
            rotation = (rotation + 90) % 360;
            return rotation;
        },
        reset() {
            zoom = 1;
            rotation = 0;
            return this.snapshot();
        },
        snapshot() {
            return { zoom, rotation };
        },
        toTransform() {
            return `scale(${zoom}) rotate(${rotation}deg)`;
        },
    };
}

/**
 * Bind a transform state to a DOM stage element.
 * @param {HTMLElement} target
 * @param {object} [options]
 */
export function createPreviewTransformer(target, options = {}) {
    const state = createTransformState(options);
    function apply() {
        if (target?.style) {
            target.style.transformOrigin = 'center center';
            target.style.transform = state.toTransform();
            target.dataset.previewZoom = String(state.zoom);
            target.dataset.previewRotation = String(state.rotation);
        }
        return state.snapshot();
    }
    return {
        apply,
        zoomIn() { const s = state.zoomIn(); apply(); return s; },
        zoomOut() { const s = state.zoomOut(); apply(); return s; },
        setZoom(value) { const s = state.setZoom(value); apply(); return s; },
        rotateLeft() { const s = state.rotateLeft(); apply(); return s; },
        rotateRight() { const s = state.rotateRight(); apply(); return s; },
        reset() { const s = state.reset(); apply(); return s; },
        snapshot: state.snapshot,
        toTransform: state.toTransform,
    };
}

/**
 * Accessible label for one gallery thumbnail. Assistive tech announces the
 * position together with the total ("Image 2 of 5") instead of a bare ordinal.
 */
export function thumbnailLabel(index, total) {
    const count = Math.max(0, Math.floor(Number(total) || 0));
    const i = Math.floor(Number(index) || 0);
    if (count < 1 || i < 1 || i > count) return '';
    return `Image ${i} of ${count}`;
}

/**
 * Build the gallery thumbnail strip. Each thumbnail is a real focusable
 * <button> with an accessible name, an exposed selected state and a roving
 * tabindex; Arrow/Home/End move between thumbnails and report the absolute
 * position through onSelect. Scalar/attribute driven so it is plain-stub
 * testable without a DOM implementation.
 *
 * @param {{total?: number, selected?: number, onSelect?: Function}} [options]
 * @returns {{element: HTMLElement, buttons: HTMLButtonElement[], selected: number,
 *   setSelected: (index: number) => void}}
 */
export function createThumbnailStrip({ total = 0, selected = 1, onSelect } = {}) {
    const strip = document.createElement('div');
    strip.className = 'plexistash-preview-thumbstrip';
    strip.setAttribute('role', 'tablist');
    strip.setAttribute('aria-label', 'Image gallery');

    const count = Math.max(0, Math.floor(Number(total) || 0));
    const initial = Math.floor(Number(selected) || 0);
    let current = count > 0 ? Math.min(count, Math.max(1, initial || 1)) : 0;
    const buttons = [];

    function sync() {
        buttons.forEach((btn, idx) => {
            const isSelected = idx + 1 === current;
            btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            btn.setAttribute('tabindex', isSelected ? '0' : '-1');
            btn.classList.toggle('is-selected', isSelected);
        });
    }

    function goTo(index, options = {}) {
        if (count < 1) return;
        current = Math.min(count, Math.max(1, Math.floor(Number(index) || 0) || 1));
        sync();
        if (options.focus && buttons[current - 1] && buttons[current - 1].focus) {
            buttons[current - 1].focus();
        }
        if (typeof onSelect === 'function') onSelect(current);
    }

    for (let i = 1; i <= count; i += 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'plexistash-preview-thumb';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-label', thumbnailLabel(i, count));
        btn.dataset.index = String(i);
        const glyph = document.createElement('i');
        glyph.className = 'ph ph-image';
        glyph.setAttribute('aria-hidden', 'true');
        btn.appendChild(glyph);
        btn.addEventListener('click', () => goTo(i));
        btn.addEventListener('keydown', (event) => {
            if (!event) return;
            let next;
            switch (event.key) {
                case 'ArrowRight': next = i % count + 1; break;
                case 'ArrowLeft': next = (i - 2 + count) % count + 1; break;
                case 'Home': next = 1; break;
                case 'End': next = count; break;
                default: return;
            }
            if (typeof event.preventDefault === 'function') event.preventDefault();
            goTo(next, { focus: true });
        });
        buttons.push(btn);
        strip.appendChild(btn);
    }
    sync();

    return {
        element: strip,
        buttons,
        get selected() { return current; },
        setSelected(index) { goTo(index); },
    };
}

function controlButton(iconName, label, onClick, extraClass = '', keyShortcut = '') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `plexistash-preview-ctrl${extraClass ? ` ${extraClass}` : ''}`;
    btn.setAttribute('aria-label', label);
    btn.title = keyShortcut ? `${label} (${keyShortcut})` : label;
    if (keyShortcut) btn.setAttribute('aria-keyshortcuts', keyShortcut);
    const glyph = document.createElement('i');
    const safe = String(iconName || 'square').replace(/^ph-/, '');
    glyph.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'square'}`;
    glyph.setAttribute('aria-hidden', 'true');
    btn.appendChild(glyph);
    btn.addEventListener('click', onClick);
    return btn;
}

/**
 * Build the preview control toolbar. Handlers are injected, so the same
 * toolbar serves the viewer dialog and the inline workspace preview.
 *
 * @param {{onZoomIn?: Function, onZoomOut?: Function, onZoomReset?: Function,
 *   onRotateLeft?: Function, onRotateRight?: Function, onFullscreen?: Function,
 *   onPrevious?: Function, onNext?: Function, onSelect?: Function}} [handlers]
 * @returns {{element: HTMLElement, stripElement: HTMLElement,
 *   setZoom: (value: number) => void,
 *   setNavigation: (index: number, total: number) => void}}
 */
export function createPreviewControls(handlers = {}) {
    const bar = document.createElement('div');
    bar.className = 'plexistash-preview-controls';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Preview controls');

    const readout = document.createElement('span');
    readout.className = 'plexistash-preview-zoom-readout';
    readout.setAttribute('aria-live', 'polite');
    readout.textContent = '100%';

    const nav = document.createElement('span');
    nav.className = 'plexistash-preview-nav-readout';
    nav.setAttribute('aria-live', 'polite');

    // Accessible gallery thumbnail strip. Kept outside the toolbar so the
    // toolbar's button contract and keyboard shortcuts stay stable.
    const stripHost = document.createElement('div');
    stripHost.className = 'plexistash-preview-thumbstrip-host';

    // Fullscreen is a toggle: its icon-only label cannot tell assistive tech
    // whether the viewer is currently fullscreen, so expose the pressed state.
    const fullscreenBtn = controlButton('arrows-out', 'Toggle fullscreen', () => handlers.onFullscreen?.(), 'plexistash-preview-ctrl-fullscreen', 'F');
    fullscreenBtn.setAttribute('aria-pressed', 'false');

    bar.append(
        controlButton('magnifying-glass-minus', 'Zoom out', () => handlers.onZoomOut?.(), 'plexistash-preview-ctrl-zoomout', '-'),
        readout,
        controlButton('magnifying-glass-plus', 'Zoom in', () => handlers.onZoomIn?.(), 'plexistash-preview-ctrl-zoomin', '+'),
        controlButton('arrows-counter-clockwise', 'Reset zoom and rotation', () => handlers.onZoomReset?.(), 'plexistash-preview-ctrl-reset', '0'),
        controlButton('arrow-counter-clockwise', 'Rotate left', () => handlers.onRotateLeft?.(), 'plexistash-preview-ctrl-rotleft', 'Q'),
        controlButton('arrow-clockwise', 'Rotate right', () => handlers.onRotateRight?.(), 'plexistash-preview-ctrl-rotright', 'E'),
        fullscreenBtn,
        controlButton('caret-left', 'Previous file', () => handlers.onPrevious?.(), 'plexistash-preview-ctrl-prev', 'ArrowLeft'),
        nav,
        controlButton('caret-right', 'Next file', () => handlers.onNext?.(), 'plexistash-preview-ctrl-next', 'ArrowRight'),
    );

    return {
        element: bar,
        stripElement: stripHost,
        setZoom(value) {
            const zoomText = `${Math.round(Number(value) * 100)}%`;
            // Both readouts are polite live regions that stay mounted for the
            // life of the toolbar. Rewriting identical text re-announces it, so
            // only touch the node when the painted value actually changes.
            if (readout.textContent !== zoomText) readout.textContent = zoomText;
        },
        setNavigation(index, total) {
            const count = Math.max(0, Number(total) || 0);
            const position = Math.min(count, Math.max(1, Number(index) || 0));
            const navText = count > 0 ? `${position} / ${count}` : '';
            if (nav.textContent !== navText) nav.textContent = navText;
            const prev = bar.querySelector('.plexistash-preview-ctrl-prev');
            const next = bar.querySelector('.plexistash-preview-ctrl-next');
            if (prev) prev.disabled = count === 0 || position <= 1;
            if (next) next.disabled = count === 0 || position >= count;
            // Keep the accessible thumbnail strip in lockstep with the readout.
            while (stripHost.firstChild) stripHost.removeChild(stripHost.firstChild);
            if (count > 0) {
                const strip = createThumbnailStrip({
                    total: count,
                    selected: position,
                    onSelect: (absolute) => handlers.onSelect?.(absolute),
                });
                stripHost.appendChild(strip.element);
            }
        },
    };
}

/**
 * Request (or exit) fullscreen for an element. Returns the action attempted so
 * callers can update a pressed state; unsupported environments return false.
 * @param {HTMLElement} element
 * @returns {boolean} true when fullscreen was requested, false when exited
 */
export function toggleFullscreen(element) {
    const doc = element?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || !element) return false;
    if (doc.fullscreenElement === element) {
        if (typeof doc.exitFullscreen === 'function') void doc.exitFullscreen().catch?.(() => {});
        return false;
    }
    if (typeof element.requestFullscreen === 'function') {
        void element.requestFullscreen().catch?.(() => {});
        return true;
    }
    return false;
}
