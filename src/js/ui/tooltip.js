/**
 * Accessible tooltip system for icon-only controls.
 *
 * Uses the `aria-describedby` tooltip pattern: the bubble is a DOM element
 * referenced by the trigger, announced on keyboard focus as well as hover,
 * and given `role="tooltip"`. Icon-only buttons with no accessible name also
 * receive an `aria-label`. Every listener and timer is removed by the returned
 * cleanup function (or by a manager's detach/detachAll).
 */

let nextTooltipId = 0;

/**
 * Pure scalar placement for the tooltip bubble.
 *
 * `position()` used to write `Math.max(0, centre)` for `left` and a raw
 * `rect.bottom + 8` for bottom-placed tips. The left clamp only guarded the
 * left edge, so a tooltip anchored to a control near the right edge was drawn
 * past the viewport and clipped; a bottom-placed tip near the lower edge was
 * clipped outright. Keep the same centring / 8px gap in the common case and
 * only flip or clamp when the bubble would leave the viewport.
 *
 * Everything here is plain numbers in / plain numbers out, so the edge cases
 * are testable without constructing a DOM.
 *
 * @param {{left:number, top:number, width:number, height:number, bottom?:number}} anchor
 * @param {{width:number, height:number}} bubble
 * @param {'top'|'bottom'} placement
 * @param {{width:number, height:number}} viewport
 * @param {number} [margin=0] - Minimum inset from a viewport edge (0 matches
 *  the old `Math.max(0, ...)` clamps).
 * @returns {{left:number, top:number}}
 */
export function resolveTooltipPosition(anchor, bubble, placement, viewport, margin = 0) {
    const num = (value) => (Number.isFinite(value) ? value : 0);
    const gap = 8;

    const aLeft = num(anchor?.left);
    const aTop = num(anchor?.top);
    const aWidth = num(anchor?.width);
    const aHeight = num(anchor?.height);
    const aBottom = Number.isFinite(anchor?.bottom) ? anchor.bottom : aTop + aHeight;
    const bWidth = num(bubble?.width);
    const bHeight = num(bubble?.height);
    const viewWidth = num(viewport?.width);
    const viewHeight = num(viewport?.height);

    // Horizontal: centre on the anchor, then clamp inside the viewport. The
    // old code only did Math.max(0, centre), so the right edge was never
    // guarded.
    const centre = aLeft + aWidth / 2 - bWidth / 2;
    const rightLimit = Math.max(margin, viewWidth - bWidth - margin);
    const left = Math.min(Math.max(centre, margin), rightLimit);

    // Vertical: prefer the requested side, flip when the other side fits, and
    // clamp as a last resort so the bubble is never clipped at an edge.
    let top;
    if (placement === 'bottom') {
        const preferred = aBottom + gap;
        if (preferred + bHeight <= viewHeight - margin) {
            top = preferred;
        } else {
            const flipped = aTop - bHeight - gap;
            top = flipped >= margin
                ? flipped
                : Math.max(margin, Math.min(preferred, viewHeight - bHeight - margin));
        }
    } else {
        const preferred = aTop - bHeight - gap;
        if (preferred >= margin) {
            top = preferred;
        } else {
            const flipped = aBottom + gap;
            top = flipped + bHeight <= viewHeight - margin
                ? flipped
                : Math.max(margin, preferred);
        }
    }

    return { left, top };
}

/**
 * Pure scalar caret placement for the tooltip bubble.
 *
 * The caret was pinned to the middle of the bubble and to the requested
 * placement side. `resolveTooltipPosition()` clamps the bubble into the
 * viewport and can flip it to the other side of the trigger, so near an edge
 * the caret pointed at empty space, and after a flip it pointed away from the
 * trigger. Keep the centred caret in the common case and only move / mirror
 * it when the resolved bubble actually moved.
 *
 * @param {{left:number, top:number, width:number, height:number, bottom?:number}} anchor
 * @param {{width:number, height:number}} bubble
 * @param {{left:number, top:number}} position - Resolved bubble position.
 * @param {'top'|'bottom'} placement - Requested side.
 * @param {number} [inset=10] - Smallest distance from a bubble corner.
 * @returns {{placement:'top'|'bottom', shift:number}} `shift` moves the caret
 *  from the bubble's midpoint along the x axis, in px.
 */
export function resolveTooltipCaret(anchor, bubble, position, placement, inset = 10) {
    const num = (value) => (Number.isFinite(value) ? value : 0);
    const aLeft = num(anchor?.left);
    const aTop = num(anchor?.top);
    const aWidth = num(anchor?.width);
    const aHeight = num(anchor?.height);
    const aBottom = Number.isFinite(anchor?.bottom) ? anchor.bottom : aTop + aHeight;
    const bWidth = num(bubble?.width);
    const bHeight = num(bubble?.height);
    const pLeft = num(position?.left);
    const pTop = num(position?.top);

    // Horizontal: aim at the trigger centre, but never let the 6px caret
    // hang over a rounded corner. A zero-width bubble degrades to a 0 shift.
    const half = bWidth / 2;
    const minOffset = Math.min(inset, half);
    const maxOffset = Math.max(half, bWidth - inset);
    const offset = Math.min(Math.max(aLeft + aWidth / 2 - pLeft, minOffset), maxOffset);

    // Vertical: the resolved position wins over the requested side, so a
    // flipped bubble keeps its caret on the anchor-facing edge.
    let side = placement === 'bottom' ? 'bottom' : 'top';
    if (pTop + bHeight <= aTop) side = 'top';
    else if (pTop >= aBottom) side = 'bottom';

    return { placement: side, shift: offset - half };
}

/**
 * Wire the scroll and Escape dismissals shared by every fixed-position
 * tooltip bubble.
 *
 * A tooltip bubble is placed once from its trigger's viewport rect, so any
 * scroll (page or nested scroller - a wheel scroll fires no mouseleave) leaves
 * it pinned over unrelated content at stale coordinates. Escape has the same
 * problem from the keyboard side: a hover-opened bubble usually leaves focus
 * on <body>, so a listener on the trigger alone never sees the key (WCAG
 * 1.4.13).
 *
 * Both listeners are attached only while the bubble can be on screen, are
 * idempotent, and are removed together by `detach()`, so no caller can leak
 * one. Scroll is capture-phase on window so nested scrollers count, and
 * passive because it never calls preventDefault. `attachScroll` /
 * `attachEscape` are separate because a caller may want a pending hover-delay
 * show cancelled by scroll before the bubble is actually visible.
 *
 * @param {() => void} onDismiss - Hides the bubble; must be safe to call when
 *  nothing is shown.
 * @returns {{attach: () => void, attachScroll: () => void, attachEscape: () => void, detach: () => void}}
 */
export function createTooltipDismissal(onDismiss) {
    let scrollAttached = false;
    let escapeAttached = false;

    function dismissOnScroll() {
        onDismiss();
    }

    function dismissOnEscape(event) {
        if (event.key === 'Escape') onDismiss();
    }

    function attachScroll() {
        if (scrollAttached) return;
        window.addEventListener('scroll', dismissOnScroll, { capture: true, passive: true });
        scrollAttached = true;
    }

    function attachEscape() {
        if (escapeAttached) return;
        document.addEventListener('keydown', dismissOnEscape);
        escapeAttached = true;
    }

    function detach() {
        if (scrollAttached) {
            window.removeEventListener('scroll', dismissOnScroll, { capture: true });
            scrollAttached = false;
        }
        if (escapeAttached) {
            document.removeEventListener('keydown', dismissOnEscape);
            escapeAttached = false;
        }
    }

    return {
        attach() {
            attachScroll();
            attachEscape();
        },
        attachScroll,
        attachEscape,
        detach,
    };
}

/**
 * Attach a tooltip to a trigger element.
 *
 * @param {Element} target - Trigger (typically an icon-only button).
 * @param {string} text - Tooltip text.
 * @param {object} [options]
 * @param {number} [options.delay=0] - Milliseconds before showing on hover/focus.
 * @param {'top'|'bottom'} [options.placement='top'] - Preferred placement.
 * @returns {Function} Cleanup: removes listeners, timers, tooltip and ARIA links.
 */
export function attachTooltip(target, text, options = {}) {
    if (!target || typeof target.setAttribute !== 'function') return () => {};
    const { delay = 0, placement = 'top' } = options;
    const message = String(text ?? '');

    const tooltip = document.createElement('div');
    tooltip.id = `pcx-tooltip-${++nextTooltipId}`;
    tooltip.className = `pcx-tooltip pcx-tooltip--${placement}`;
    tooltip.setAttribute('role', 'tooltip');
    tooltip.textContent = message;
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    // Link the bubble without clobbering any existing descriptions.
    const describedBy = (target.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    if (!describedBy.includes(tooltip.id)) describedBy.push(tooltip.id);
    target.setAttribute('aria-describedby', describedBy.join(' '));

    // Icon-only buttons need an accessible *name*, not just a description.
    let addedLabel = false;
    const hasName = target.hasAttribute('aria-label') ||
        target.hasAttribute('aria-labelledby') ||
        (target.textContent || '').trim().length > 0;
    if (!hasName && message) {
        target.setAttribute('aria-label', message);
        addedLabel = true;
    }

    let timer = null;
    let visible = false;
    const dismissal = createTooltipDismissal(() => hide());

    // The bubble is positioned once from its trigger's rect. A re-render can
    // remove the trigger without firing mouseleave or blur, which used to
    // leave the bubble pinned over unrelated content until a scroll or
    // Escape. Watch the document only while the bubble can be on screen:
    // armed before the hover delay (so a pending show is cancelled too), and
    // disconnected by hide() / cleanup so nothing leaks.
    let removalObserver = null;
    function watchTriggerRemoval() {
        if (removalObserver) return;
        // `window` is not always the global object in tests, so prefer the
        // constructor reachable from it and fall back to the bare global.
        const Observer = window.MutationObserver ||
            (typeof MutationObserver === 'function' ? MutationObserver : null);
        const root = document.documentElement;
        if (!Observer || !root) return;
        removalObserver = new Observer(() => {
            if (!target.isConnected) hide();
        });
        removalObserver.observe(root, { childList: true, subtree: true });
    }

    function stopWatchingTriggerRemoval() {
        if (!removalObserver) return;
        removalObserver.disconnect();
        removalObserver = null;
    }

    function position() {
        if (typeof target.getBoundingClientRect !== 'function') return;
        const rect = target.getBoundingClientRect();
        const tip = tooltip.getBoundingClientRect();
        const { left, top } = resolveTooltipPosition(
            { left: rect.left, top: rect.top, width: rect.width, height: rect.height, bottom: rect.bottom },
            { width: tip.width, height: tip.height },
            placement,
            { width: window.innerWidth, height: window.innerHeight },
        );
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
        // The clamp may have pushed the bubble off-centre or flipped it to the
        // other side of the trigger; keep the caret pointing at the trigger.
        const caret = resolveTooltipCaret(
            { left: rect.left, top: rect.top, width: rect.width, height: rect.height, bottom: rect.bottom },
            { width: tip.width, height: tip.height },
            { left, top },
            placement,
        );
        tooltip.className = `pcx-tooltip pcx-tooltip--${caret.placement}`;
        tooltip.style.setProperty('--pcx-tooltip-caret-shift', `${caret.shift}px`);
    }

    function show() {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        if (visible) return;
        // Scroll and trigger removal are armed before the hover delay so a
        // pending show is cancelled instead of opening at stale coordinates.
        dismissal.attachScroll();
        watchTriggerRemoval();
        timer = setTimeout(() => {
            timer = null;
            visible = true;
            tooltip.hidden = false;
            position();
            dismissal.attachEscape();
        }, Math.max(0, Number(delay) || 0));
    }

    function hide() {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        stopWatchingTriggerRemoval();
        dismissal.detach();
        if (!visible) return;
        visible = false;
        tooltip.hidden = true;
    }

    function onKeydown(event) {
        if (event.key === 'Escape' && visible) {
            event.preventDefault();
            hide();
        }
    }

    target.addEventListener('mouseenter', show);
    target.addEventListener('focus', show);
    target.addEventListener('mouseleave', hide);
    target.addEventListener('blur', hide);
    target.addEventListener('keydown', onKeydown);

    let cleaned = false;
    return function cleanup() {
        if (cleaned) return;
        cleaned = true;
        if (timer !== null) clearTimeout(timer);
        stopWatchingTriggerRemoval();
        dismissal.detach();
        target.removeEventListener('mouseenter', show);
        target.removeEventListener('focus', show);
        target.removeEventListener('mouseleave', hide);
        target.removeEventListener('blur', hide);
        target.removeEventListener('keydown', onKeydown);

        const remaining = (target.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter((id) => id && id !== tooltip.id);
        if (remaining.length) target.setAttribute('aria-describedby', remaining.join(' '));
        else target.removeAttribute('aria-describedby');
        if (addedLabel) target.removeAttribute('aria-label');
        if (tooltip.parentNode) tooltip.parentNode.removeChild(tooltip);
    };
}

/** Detach a single tooltip previously created by the shared manager. */
export function detachTooltip(target) {
    return sharedManager.detach(target);
}

/** Create an independent registry of tooltips with bulk cleanup. */
export function createTooltipManager() {
    const entries = new Map();
    return {
        attach(target, text, options) {
            entries.get(target)?.();
            const cleanup = attachTooltip(target, text, options);
            entries.set(target, cleanup);
            return () => {
                cleanup();
                if (entries.get(target) === cleanup) entries.delete(target);
            };
        },
        detach(target) {
            const cleanup = entries.get(target);
            if (!cleanup) return false;
            cleanup();
            entries.delete(target);
            return true;
        },
        detachAll() {
            entries.forEach((cleanup) => cleanup());
            entries.clear();
        },
        get size() { return entries.size; },
    };
}

const sharedManager = createTooltipManager();

/** Attach a tooltip through the shared manager (detaches any previous one). */
export function registerTooltip(target, text, options) {
    return sharedManager.attach(target, text, options);
}

/**
 * Wire every `[data-tooltip]` element under a root.
 * @param {ParentNode} [root=document]
 * @returns {object} The manager holding the created tooltips (call detachAll to undo).
 */
export function initTooltips(root = document) {
    const manager = createTooltipManager();
    root.querySelectorAll('[data-tooltip]').forEach((element) => {
        manager.attach(element, element.getAttribute('data-tooltip'), {
            placement: element.getAttribute('data-tooltip-placement') || 'top',
        });
    });
    return manager;
}
