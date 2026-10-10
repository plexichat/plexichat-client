/**
 * @fileoverview Shared PlexiAPI facade instance.
 *
 * The aggregated client object lives here — in a module that imports only
 * the dependency-free shared state — so domain modules (settings.js,
 * messages.js, ...) and core.js can reference it without participating in
 * the index.js <-> core.js import cycle. Before this split, importing any
 * leaf domain module as the entry point evaluated index.js's method
 * assembly while core.js's exported bindings were still in their temporal
 * dead zone, crashing real browser ESM with a ReferenceError.
 *
 * index.js populates the instance with the assembled domain methods; the
 * accessors below keep live state (`token`, `baseUrl`, ...) observable by
 * the request machinery in core.js and external consumers alike.
 *
 * @module api/facade
 */

import { state } from './state.js';

/**
 * The aggregated API client. Methods are attached by index.js at assembly
 * time (see {@link https://github.com/plexichat|index.js}); only the live-
 * state accessors are defined here.
 *
 * @type {Object}
 */
const PlexiAPI = {
  get baseUrl() {
    return state.baseUrl;
  },
  set baseUrl(value) {
    state.baseUrl = value;
  },
  get token() {
    return state.token;
  },
  set token(value) {
    state.token = value;
  },
  get accessToken() {
    return state.accessToken;
  },
  set accessToken(value) {
    state.accessToken = value;
  },
  get serverVersion() {
    return state.serverVersion;
  },
  set serverVersion(value) {
    state.serverVersion = value;
  },
  get clientVersion() {
    return state.clientVersion;
  },
  set clientVersion(value) {
    state.clientVersion = value;
  },
  get isCompatible() {
    return state.isCompatible;
  },
  set isCompatible(value) {
    state.isCompatible = value;
  },
  get updateRequired() {
    return state.updateRequired;
  },
  set updateRequired(value) {
    state.updateRequired = value;
  },
};

export { PlexiAPI };
