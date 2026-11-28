/**
 * Voice media permission failures (microphone, camera, screen share).
 *
 * A denied permission or a missing device used to either disappear entirely
 * (screen sharing rejected with NotAllowedError was treated as a silent user
 * cancel) or surface a bare "Camera access denied" toast with no next step.
 * Every failure now maps to an actionable message, routed through showToast
 * (the app's announced error channel), and the toggle that triggered it is
 * put back into its real, unpressed state.
 *
 * Pure helpers: no DOM APIs here, so the behaviour is testable with plain
 * stubs and scalar/attribute assertions.
 */

const VOICE_MEDIA_COPY = Object.freeze({
    microphone: {
        label: 'Microphone',
        denied: "Microphone access denied. Allow microphone access in your browser's site settings, then try again.",
        missing: 'No microphone found. Connect a microphone, then try again.',
    },
    camera: {
        label: 'Camera',
        denied: "Camera access denied. Allow camera access in your browser's site settings, then try again.",
        missing: 'No camera found. Connect a camera, then try again.',
    },
    'screen share': {
        label: 'Screen sharing',
        denied: 'Screen sharing access denied. Allow screen sharing for this site in your browser, then try again.',
        missing: 'No screen was available to share. Check your display connection, then try again.',
    },
});

const VOICE_MEDIA_FALLBACK = Object.freeze({
    label: 'Media device',
    denied: "Media access denied. Check this site's permissions in your browser settings, then try again.",
    missing: 'No media device found. Connect a device, then try again.',
});

const VOICE_MEDIA_DENIED = new Set(['NotAllowedError', 'PermissionDeniedError', 'SecurityError']);
const VOICE_MEDIA_MISSING = new Set(['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError']);

/** @returns {string} an announced error message carrying a recovery hint. */
export function voiceMediaErrorMessage(device, err) {
    const copy = Object.prototype.hasOwnProperty.call(VOICE_MEDIA_COPY, device)
        ? VOICE_MEDIA_COPY[device]
        : VOICE_MEDIA_FALLBACK;
    const error = err && typeof err === 'object' ? err : null;
    const name = error && typeof error.name === 'string' ? error.name : '';
    if (VOICE_MEDIA_DENIED.has(name)) return copy.denied;
    if (VOICE_MEDIA_MISSING.has(name)) return copy.missing;
    const detail = error && typeof error.message === 'string'
        && error.message.length > 0 && error.message.length <= 160
        ? ` (${error.message})`
        : '';
    return `${copy.label} unavailable. Check this site's permissions in your browser settings, then try again.${detail}`;
}

/** Reflect the real toggle state on an icon-only button. */
export function setVoiceTogglePressed(btn, active) {
    if (!btn || typeof btn.setAttribute !== 'function') return false;
    const pressed = Boolean(active);
    btn.setAttribute('aria-pressed', String(pressed));
    if (btn.classList && typeof btn.classList.toggle === 'function') {
        btn.classList.toggle('active', pressed);
    }
    return true;
}

/**
 * Report a failed media permission request and roll the toggle back.
 * `notify` is the announced-error sink (window.showToast in the app), called
 * with (message, 'error') so the toast centre announces it assertively.
 */
export function reportVoiceMediaFailure(device, err, notify, btn) {
    const message = voiceMediaErrorMessage(device, err);
    if (typeof notify === 'function') notify(message, 'error');
    setVoiceTogglePressed(btn, false);
    return message;
}

/**
 * Voice connection-drop feedback.
 *
 * The peer reconnect loop used to give up with nothing but a console warning:
 * the user was left in a panel that still looked connected while that peer's
 * audio was gone for good. The terminal drop now surfaces one actionable
 * message through the voice status live region and the announced-error toast.
 *
 * Auto-reconnect attempts are progress, not a state change: noteAttempt()
 * deliberately leaves the live region untouched so a flapping peer cannot
 * flood assistive tech. Only the terminal drop is announced, and only once --
 * repeated callbacks from several failed peers (or repeated state-change
 * frames) are deduped.
 *
 * Pure helper: the region and notify sink are injected, so this is testable
 * with plain stubs and scalar/attribute assertions.
 */
export const VOICE_DROP_MESSAGE =
    'Voice connection lost. Rejoin the channel to try again.';

export function createVoiceDropAnnouncer(region, notify) {
    let announced = false;

    function announce() {
        if (!region) return;
        if (region.textContent !== VOICE_DROP_MESSAGE) {
            region.textContent = VOICE_DROP_MESSAGE;
        }
        if (typeof region.setAttribute === 'function') {
            if (region.getAttribute('role') !== 'status') region.setAttribute('role', 'status');
            if (region.getAttribute('aria-live') !== 'polite') region.setAttribute('aria-live', 'polite');
            if (region.getAttribute('aria-atomic') !== 'true') region.setAttribute('aria-atomic', 'true');
        }
        if (typeof region.className === 'string' && region.className.indexOf('failed') === -1) {
            region.className = 'voice-status failed';
        }
    }

    return {
        noteAttempt() {
            // Intentionally silent: retries must not spam the live region.
        },
        announceDrop() {
            if (announced) return false;
            announced = true;
            announce();
            if (typeof notify === 'function') notify(VOICE_DROP_MESSAGE, 'error');
            return true;
        },
        reset() {
            announced = false;
            if (region && region.textContent === VOICE_DROP_MESSAGE) {
                region.textContent = '';
            }
        },
    };
}

/**
 * Voice connection-quality announcements for assistive technology.
 *
 * The quality dot already carries a text alternative, but mutating the
 * aria-label of a dot the user is not focused on is silent to a screen reader.
 * A degraded connection must instead surface a discrete text message in one
 * persistent polite live region. Quality frames (and the 5s local stats poll)
 * arrive continuously, so the announcer writes ONLY on a level change:
 * repeated frames at the same degraded level emit nothing (no per-frame
 * live-region flooding), and a return to Good clears the last message.
 *
 * Pure helper: the region is injected, so this is testable with plain stubs
 * and scalar/attribute assertions (no DOM APIs, no happy-dom).
 */
export const VOICE_QUALITY_LIVE_REGION_ID = 'voice-quality-live-region';

export const VOICE_QUALITY_MESSAGE = Object.freeze({
    Poor: 'Voice connection quality is poor. Audio may be intermittent.',
    Fair: 'Voice connection quality is fair.',
});

export function createVoiceQualityAnnouncer(region) {
    let level = 'Good';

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
        noteQuality(label) {
            const next = (label === 'Poor' || label === 'Fair') ? label : 'Good';
            if (next === level) return false; // steady state: never write per frame
            level = next;
            write(next === 'Good' ? '' : VOICE_QUALITY_MESSAGE[next]);
            return true;
        },
        reset() {
            level = 'Good';
            write('');
        },
    };
}


/**
 * Voice connection status announcements for assistive technology.
 *
 * The accepted-join path used to write `Connected to voice server` straight
 * into #voice-connection-status on every VOICE_SERVER_UPDATE, and leaving a
 * channel wrote nothing there. Neither path deduped repeated frames nor
 * guaranteed the node was a live region when the panel was re-rendered. Both
 * transitions now route through one announcer with clear copy: identical
 * states are written once, and role/live/atomic are re-asserted idempotently
 * so a freshly mounted status node still announces.
 *
 * Pure helper: the region is injected, so this is testable with plain stubs
 * and scalar/attribute assertions (no DOM APIs, no happy-dom).
 */
export const VOICE_CONNECTION_MESSAGE = Object.freeze({
    connected: 'Connected to voice server',
    disconnected: 'Disconnected from voice channel',
});

export function createVoiceConnectionAnnouncer(region) {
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

    function announce(state) {
        if (last === state) return false; // identical state: no re-announcement
        last = state;
        write(VOICE_CONNECTION_MESSAGE[state]);
        return true;
    }

    return {
        announceConnected() { return announce('connected'); },
        announceDisconnected() { return announce('disconnected'); },
        reset() { last = null; },
    };
}
