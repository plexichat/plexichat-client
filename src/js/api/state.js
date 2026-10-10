/**
 * @fileoverview Shared mutable runtime state for the API client.
 *
 * The original single-object `PlexiAPI` kept `token`, `baseUrl` and
 * `accessToken` as properties that both the internal request machinery and
 * external consumers (login/register/websocket) could read and write. After
 * the module split these must live in one shared object so every module — and
 * the aggregated `PlexiAPI` facade — observe the same values.
 *
 * @module api/state
 */

/**
 * @typedef {Object} ApiState
 * @property {string|null} baseUrl
 * @property {string|null} token
 * @property {string|null} accessToken
 * @property {string|null} serverVersion
 * @property {string|null} clientVersion
 * @property {boolean} isCompatible
 * @property {boolean} updateRequired
 */

/** @type {ApiState} */
const state = {
  baseUrl: null,
  token: null,
  accessToken: null,
  serverVersion: null,
  clientVersion: null,
  isCompatible: true,
  updateRequired: false,
};

/**
 * Session-end cleanup callbacks.
 *
 * Lives here — in the dependency-free leaf module — rather than in core.js
 * because domain modules (settings.js, messages.js, channels.js, ...) call
 * {@link registerSessionCleanup} at module-evaluation time. Under the
 * core.js <-> index.js <-> settings.js import cycle, those bodies can run
 * while core.js has not evaluated yet, so a registry kept there would sit
 * in its temporal dead zone and throw a ReferenceError during import.
 *
 * @type {Set<() => void>}
 */
const _sessionCleanupCallbacks = new Set();

/**
 * Register a callback invoked whenever session state is cleared (logout or
 * expired-session sign-out). Duplicate registrations are ignored by the Set.
 * @param {() => void} callback
 */
function registerSessionCleanup(callback) {
  if (typeof callback === "function") _sessionCleanupCallbacks.add(callback);
}

export { state, _sessionCleanupCallbacks, registerSessionCleanup };
