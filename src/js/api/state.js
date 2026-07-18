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

export { state };
