/**
 * Self mute/deafen state announcements for assistive technology.
 *
 * The icon-only mic/deafen toggles expose aria-pressed and an accessible name,
 * but mutating either attribute is silent to a screen reader whose focus stays
 * on the button. Route every real state change into one persistent polite live
 * region so the user hears Muted / Unmuted / Deafened / Undeafened.
 *
 * The announcer dedupes by (muted, deafened): repeated voice-state-changed
 * frames, repaints and redundant refresh calls write nothing, so it cannot
 * flood assistive tech. The first observation only establishes the baseline
 * (no announcement on page load). Deafening also mutes the mic locally; the
 * deafen transition wins so a single click yields one announcement.
 *
 * Pure helper: the region is injected, so this is testable with plain stubs
 * and scalar/attribute assertions (no DOM APIs, no happy-dom).
 */
export const VOICE_SELF_STATE_LIVE_REGION_ID = 'voice-self-state-live-region';

export const VOICE_SELF_STATE_MESSAGE = Object.freeze({
    muted: 'Muted',
    unmuted: 'Unmuted',
    deafened: 'Deafened',
    undeafened: 'Undeafened',
});

export function createVoiceSelfStateAnnouncer(region) {
    let last = null;

    function write(text) {
        if (!region) return;
        if (region.textContent !== text) region.textContent = text;
        if (typeof region.setAttribute === 'function') {
            if (region.getAttribute('role') !== 'status') region.setAttribute('role', 'status');
            if (region.getAttribute('aria-live') !== 'polite') region.setAttribute('aria-live', 'polite');
            if (region.getAttribute('aria-atomic') !== 'true') region.setAttribute('aria-atomic', 'true');
        }
    }

    return {
        noteState(muted, deafened) {
            const nextMuted = Boolean(muted);
            const nextDeafened = Boolean(deafened);
            if (last && last.muted === nextMuted && last.deafened === nextDeafened) return false;
            const previous = last;
            last = { muted: nextMuted, deafened: nextDeafened };
            if (!previous) return false; // initial sync: establish baseline silently
            let message = null;
            if (nextDeafened !== previous.deafened) {
                message = nextDeafened ? VOICE_SELF_STATE_MESSAGE.deafened : VOICE_SELF_STATE_MESSAGE.undeafened;
            } else if (nextMuted !== previous.muted) {
                message = nextMuted ? VOICE_SELF_STATE_MESSAGE.muted : VOICE_SELF_STATE_MESSAGE.unmuted;
            }
            if (message === null) return false;
            write(message);
            return true;
        },
        reset() {
            last = null;
            write('');
        },
    };
}
