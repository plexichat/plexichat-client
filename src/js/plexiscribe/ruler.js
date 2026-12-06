/**
 * Interactive ruler for PlexiScribe's print layout.
 *
 * Renders centimetre ticks plus two keyboard/pointer accessible margin
 * handles. Dragging or arrow-keying a handle updates the page margins through
 * the supplied callback, so the ruler and the page setup never disagree.
 */
import { clampMargin, resolvePageDimensions } from './proofing.js';

export const MIN_MARGIN = 0;
export const MAX_MARGIN = 50;

/** Convert a pointer delta (px) into a bounded margin value (mm). */
export function marginFromDelta(deltaPx, pxPerMm, startMm, side = 'left') {
    const per = Math.max(0.1, Number(pxPerMm) || 1);
    const direction = side === 'right' ? -1 : 1;
    const raw = (Number(startMm) || 0) + (Number(deltaPx) || 0) * direction / per;
    return Math.max(MIN_MARGIN, Math.min(MAX_MARGIN, Math.round(raw)));
}

export function createRuler(ctx) {
    const state = ctx.state || {};
    const MODAL_ID = ctx.MODAL_ID || 'plexiscribe-modal';
    const onMarginsChange = typeof ctx.onMarginsChange === 'function' ? ctx.onMarginsChange : null;

    let rulerEl = null;
    let innerEl = null;
    let handles = null;
    let resizeHandler = null;
    let refreshFrame = 0;
    const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
        ? globalThis.requestAnimationFrame.bind(globalThis)
        : (cb) => setTimeout(cb, 0);

    function dims() {
        return resolvePageDimensions(state.pageSize, state.orientation);
    }

    function pxPerMm() {
        let width = 0;
        if (innerEl && innerEl.getBoundingClientRect) {
            width = innerEl.getBoundingClientRect().width;
        }
        if (!width && innerEl) width = innerEl.clientWidth || 0;
        return width > 0 ? width / dims().width : 3.78;
    }

    function buildHandle(side) {
        const handle = document.createElement('div');
        handle.className = 'plexiscribe-margin-handle plexiscribe-margin-' + side;
        handle.setAttribute('role', 'slider');
        handle.tabIndex = 0;
        handle.setAttribute('aria-label', side === 'left' ? 'Left margin' : 'Right margin');
        handle.setAttribute('aria-valuemin', String(MIN_MARGIN));
        handle.setAttribute('aria-valuemax', String(MAX_MARGIN));
        handle.setAttribute('aria-valuenow', String(clampMargin(state.margins)));
        handle.setAttribute('aria-valuetext', clampMargin(state.margins) + ' millimetres');
        handle.title = (side === 'left' ? 'Left' : 'Right') + ' margin — drag or use arrow keys';

        handle.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            const startX = Number(event.clientX) || 0;
            const startMm = clampMargin(state.margins);
            const per = pxPerMm();
            if (handle.setPointerCapture && event.pointerId != null) {
                try { handle.setPointerCapture(event.pointerId); } catch (_err) { /* noop */ }
            }
            const move = (ev) => {
                const delta = (Number(ev.clientX) || 0) - startX;
                setMargin(marginFromDelta(delta, per, startMm, side), true);
            };
            const up = () => {
                document.removeEventListener('pointermove', move);
                document.removeEventListener('pointerup', up);
                document.removeEventListener('pointercancel', up);
            };
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', up);
            document.addEventListener('pointercancel', up);
        });

        handle.addEventListener('keydown', (event) => {
            const current = clampMargin(state.margins);
            let next = null;
            if (event.key === 'ArrowRight') next = marginFromDelta(1, 1, current, side);
            else if (event.key === 'ArrowLeft') next = marginFromDelta(-1, 1, current, side);
            else if (event.key === 'PageUp') next = marginFromDelta(5, 1, current, side);
            else if (event.key === 'PageDown') next = marginFromDelta(-5, 1, current, side);
            else if (event.key === 'Home') next = MIN_MARGIN;
            else if (event.key === 'End') next = MAX_MARGIN;
            if (next == null) return;
            event.preventDefault();
            setMargin(next);
        });
        return handle;
    }

    function buildScale() {
        const pageWidthMm = dims().width;
        const ticks = document.createElement('div');
        ticks.className = 'plexiscribe-ruler-ticks';
        for (let mm = 0; mm <= pageWidthMm; mm += 5) {
            const tick = document.createElement('span');
            tick.className = 'plexiscribe-ruler-tick' + (mm % 10 === 0 ? ' major' : '');
            tick.style.left = (mm / pageWidthMm * 100) + '%';
            if (mm % 10 === 0 && mm > 0) {
                const label = document.createElement('span');
                label.className = 'plexiscribe-ruler-label';
                label.textContent = String(mm / 10);
                tick.appendChild(label);
            }
            ticks.appendChild(tick);
        }
        return ticks;
    }

    // Pointer drags and window resizes fire far more often than paint. Each
    // refresh() rebuilds the whole tick scale via replaceChild(buildScale(), ...)
    // and writes handle styles, so coalesce bursts into one run per frame.
    function scheduleRefresh() {
        if (refreshFrame) return;
        refreshFrame = scheduleFrame(() => {
            refreshFrame = 0;
            refresh();
        });
    }

    function refresh() {
        if (!rulerEl || !innerEl) return;
        const pageWidthMm = dims().width;
        innerEl.replaceChild(buildScale(), innerEl.firstChild);
        const pct = clampMargin(state.margins) / pageWidthMm * 100;
        if (handles) {
            handles.left.style.left = pct + '%';
            handles.right.style.right = pct + '%';
            [handles.left, handles.right].forEach((h) => {
                const value = clampMargin(state.margins);
                h.setAttribute('aria-valuenow', String(value));
                h.setAttribute('aria-valuetext', value + ' millimetres');
            });
        }
    }

    function setMargin(mm, defer) {
        const value = clampMargin(mm);
        if (onMarginsChange) onMarginsChange(value);
        else state.margins = value;
        if (defer) scheduleRefresh();
        else refresh();
        return value;
    }

    function wire() {
        rulerEl = document.getElementById(MODAL_ID + '-ruler');
        if (!rulerEl) return false;
        rulerEl.innerHTML = '';
        innerEl = document.createElement('div');
        innerEl.className = 'plexiscribe-ruler-inner';
        innerEl.appendChild(buildScale());
        handles = { left: buildHandle('left'), right: buildHandle('right') };
        innerEl.appendChild(handles.left);
        innerEl.appendChild(handles.right);
        rulerEl.appendChild(innerEl);
        refresh();
        if (!resizeHandler) {
            resizeHandler = () => scheduleRefresh();
            window.addEventListener('resize', resizeHandler);
        }
        return true;
    }

    function destroy() {
        if (resizeHandler) window.removeEventListener('resize', resizeHandler);
        if (refreshFrame && typeof globalThis.cancelAnimationFrame === 'function') {
            globalThis.cancelAnimationFrame(refreshFrame);
        }
        refreshFrame = 0;
        resizeHandler = null;
        rulerEl = innerEl = handles = null;
    }

    return { wire, refresh, setMargin, destroy };
}
