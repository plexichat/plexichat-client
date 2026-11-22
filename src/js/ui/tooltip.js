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

    function position() {
        if (typeof target.getBoundingClientRect !== 'function') return;
        const rect = target.getBoundingClientRect();
        const tip = tooltip.getBoundingClientRect();
        const centre = rect.left + rect.width / 2 - tip.width / 2;
        tooltip.style.left = `${Math.max(0, centre)}px`;
        tooltip.style.top = placement === 'bottom'
            ? `${rect.bottom + 8}px`
            : `${Math.max(0, rect.top - tip.height - 8)}px`;
    }

    function show() {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        if (visible) return;
        timer = setTimeout(() => {
            timer = null;
            visible = true;
            tooltip.hidden = false;
            position();
        }, Math.max(0, Number(delay) || 0));
    }

    function hide() {
        if (timer !== null) { clearTimeout(timer); timer = null; }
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
