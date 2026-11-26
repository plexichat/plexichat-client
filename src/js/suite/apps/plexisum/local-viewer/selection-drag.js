/**
 * Range-selection drag for the local PlexiSum viewer.
 *
 * mousemove can fire far above the paint rate. Every selectCell() forces
 * layout (scrollIntoView on the newly selected cell) and repaints the
 * selection, so coalesce the burst into one update per animation frame while
 * still painting the exact cell under the pointer when the drag ends.
 * Scalar frame state only; no DOM is retained between frames.
 */
function createFrameCoalescer(callback) {
    let frame = 0;
    return {
        schedule() {
            if (frame) return;
            const raf = globalThis.requestAnimationFrame;
            if (typeof raf !== 'function') {
                callback();
                return;
            }
            frame = raf(() => {
                frame = 0;
                callback();
            });
        },
        cancel() {
            if (frame && typeof globalThis.cancelAnimationFrame === 'function') {
                globalThis.cancelAnimationFrame(frame);
            }
            frame = 0;
        },
        get pending() { return frame !== 0; },
    };
}

export function installSelectionDrag({ api, live, gridWrap, root, showSelected }) {
    let lastEvent = null;
    const coalescer = createFrameCoalescer(() => {
        const event = lastEvent;
        lastEvent = null;
        if (!event || !live.dragState) return;
        const position = api.cellFromEvent(event);
        if (position) api.selectCell(position.row, position.col, { extend: true });
    });

    gridWrap.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return;
        if (live.activeEdit) api.finishEdit(true, null);
        const position = api.cellFromEvent(event);
        if (!position) return;
        api.selectCell(position.row, position.col, { extend: event.shiftKey });
        showSelected?.();
        live.dragState = { startX: event.clientX, startY: event.clientY, moved: false };
        root.focus();
    });

    const onDragMove = (event) => {
        const drag = live.dragState;
        if (!drag) return;
        const moved = Math.abs(event.clientX - drag.startX)
            + Math.abs(event.clientY - drag.startY) > 3;
        if (!drag.moved && !moved) return;
        drag.moved = true;
        lastEvent = event;
        coalescer.schedule();
    };

    const onDragEnd = () => {
        const drag = live.dragState;
        if (!drag) return;
        coalescer.cancel();
        const event = lastEvent;
        lastEvent = null;
        if (drag.moved && event) {
            const position = api.cellFromEvent(event);
            if (position) api.selectCell(position.row, position.col, { extend: true });
        }
        live.suppressClick = drag.moved;
        live.dragState = null;
    };

    document.addEventListener('mousemove', onDragMove);
    document.addEventListener('mouseup', onDragEnd);

    return () => {
        coalescer.cancel();
        lastEvent = null;
        document.removeEventListener('mousemove', onDragMove);
        document.removeEventListener('mouseup', onDragEnd);
    };
}
