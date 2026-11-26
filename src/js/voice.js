import { createVoiceState } from './voice/state.js';
import { createConnectionMethods } from './voice/connection.js';
import { createSessionMethods } from './voice/session.js';
import { createMediaMethods } from './voice/media.js';
import { createUiMethods } from './voice/ui.js';
/**
 * Plexichat Voice/Video/Screen Share Module
 * Multi-peer (mesh) WebRTC using the gateway for signaling.
 */

/**
 * Normalize ``id`` / ``*_id`` / ``*_ids`` / ``*Id`` / ``*Ids`` fields to
 * decimal strings.
 *
 * Mirror of ``src/js/snowflakes.js``. Voice frames are written straight to
 * ``AppState.ws`` (they bypass the websocket ``send`` funnel), so the ids must
 * be normalized here. This module is loaded as a plain script by the DOM tests,
 * which eval the source and cannot resolve an ESM import, hence the local
 * copy rather than an import of the shared helper.
 */

const VoiceManager = window.VoiceManager || {};

// The method groups are detached object literals so each file stays small;
// Object.assign keeps every method's `this` bound to VoiceManager, which is
// how the call sites (VoiceManager.joinChannel(), this._cleanup()) expect it.
Object.assign(
    VoiceManager,
    createVoiceState(),
    createConnectionMethods(),
    createSessionMethods(),
    createMediaMethods(),
    createUiMethods()
);

// Initialize on load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VoiceManager.init());
} else {
    VoiceManager.init();
}

// Expose to window for cross-chunk access (Vite ESM isolation)
window.VoiceManager = VoiceManager;
