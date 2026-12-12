/**
 * Typing-status announcement policy, shared by the message UI.
 *
 * The visible `.typing-indicator` is animated and its text is swapped
 * silently, so a polite live region mirrors the localizable status copy.
 * Keeping this policy dependency-free makes the two assistive-tech guarantees
 * verifiable with plain object stubs (no happy-dom DOM deep-diff):
 *
 *  1. No per-frame flood: identical typing packets are a no-op; the region is
 *     only written when its announced text actually changes.
 *  2. Stable semantics: a pre-existing node with the region id can be a stale
 *     composer node or a clobbering payload. Re-assert role=status,
 *     aria-live=polite, aria-atomic=true and the visually-hidden utility class
 *     before any status is written, so a screen reader always announces it.
 */
export const TYPING_LIVE_REGION_ID = 'typing-live-region';
const SR_ONLY_CLASS = 'pcx-sr-only';

/** Localizable status copy for the visible indicator and the live region. */
export function typingStatusText(names) {
    const list = Array.isArray(names) ? names : [];
    if (list.length === 1) return `${list[0]} is typing`;
    if (list.length === 2) return `${list[0]} and ${list[1]} are typing`;
    return `${list.length} people are typing`;
}

/** True only when the node already carries the full stable live-region semantics. */
export function hasTypingLiveRegionSemantics(region) {
    if (!region || typeof region.getAttribute !== 'function') return false;
    if (region.getAttribute('role') !== 'status') return false;
    if (region.getAttribute('aria-live') !== 'polite') return false;
    if (region.getAttribute('aria-atomic') !== 'true') return false;
    if (typeof region.classList?.contains === 'function' &&
        !region.classList.contains(SR_ONLY_CLASS)) return false;
    return true;
}

/**
 * Force a node into the canonical typing live-region shape. Never touches text
 * content (that is the caller's announcement write). Returns true when any
 * attribute or class was actually repaired.
 */
export function ensureTypingLiveRegionSemantics(region) {
    if (!region || typeof region.getAttribute !== 'function' ||
        typeof region.setAttribute !== 'function') return false;
    let changed = false;
    const set = (name, value) => {
        if (region.getAttribute(name) !== value) {
            region.setAttribute(name, value);
            changed = true;
        }
    };
    set('role', 'status');
    set('aria-live', 'polite');
    set('aria-atomic', 'true');
    if (typeof region.classList?.add === 'function' &&
        !region.classList.contains(SR_ONLY_CLASS)) {
        region.classList.add(SR_ONLY_CLASS);
        changed = true;
    }
    return changed;
}

/**
 * Dedicated polite live region for typing status.
 *
 * The visible `.typing-indicator` is created and removed (and its text swapped)
 * silently, so assistive tech is never told that someone started or stopped
 * typing. This persistent, visually hidden region mirrors the same localizable
 * copy through one predictable channel. Keeping it empty whenever nobody is
 * typing preserves account-switch isolation: a previous account's or channel's
 * typist label can never be read out after a switch.
 *
 * @returns {HTMLElement|null} the single persistent region, or null when there
 *   is no document or no composer container to anchor it to
 */
export function ensureTypingLiveRegion() {
    if (typeof document === 'undefined') return null;
    let region = document.getElementById(TYPING_LIVE_REGION_ID);
    if (region) {
        // A stale or clobbered node with this id is reused rather than replaced.
        // Re-assert the polite semantics so typing status is never written into
        // an element that assistive tech will not announce.
        ensureTypingLiveRegionSemantics(region);
        return region;
    }
    const inputContainer = document.getElementById('message-input-container');
    if (!inputContainer || !inputContainer.parentNode) return null;
    region = document.createElement('div');
    region.id = TYPING_LIVE_REGION_ID;
    region.textContent = '';
    // Existing sr-only utility: visually hidden, no layout/style changes.
    ensureTypingLiveRegionSemantics(region);
    inputContainer.parentNode.insertBefore(region, inputContainer);
    return region;
}

/**
 * Per-frame dedupe gate: one polite announcement per distinct status string.
 * Identical packets (the common TYPING_START timer case) never rewrite the
 * region, so a burst of frames cannot flood assistive tech.
 */
export function needsTypingAnnouncement(region, text) {
    if (!region) return false;
    return region.textContent !== text;
}
