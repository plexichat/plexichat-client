/**
 * @fileoverview Aggregated PlexiAPI facade.
 *
 * The API client was split from a single `api.js` object into domain modules.
 * This module re-assembles those modules into the single `PlexiAPI` object that
 * the rest of the application consumes (e.g. `PlexiAPI.getMe()`,
 * `PlexiAPI.token`). It also mirrors the object onto `window.PlexiAPI` and kicks
 * off initialization, matching the behaviour of the original api.js.
 *
 * @module api
 */

import { state } from './state.js';

import * as core from './core.js';
import * as auth from './auth.js';
import * as users from './users.js';
import * as profiles from './profiles.js';
import * as settings from './settings.js';
import * as password from './password.js';
import * as twofa from './twofa.js';
import * as passkeys from './passkeys.js';
import * as sessions from './sessions.js';
import * as security from './security.js';
import * as relationships from './relationships.js';
import * as servers from './servers.js';
import * as members from './members.js';
import * as roles from './roles.js';
import * as invites from './invites.js';
import * as channels from './channels.js';
import * as channelMgmt from './channel-mgmt.js';
import * as messages from './messages.js';
import * as reactions from './reactions.js';
import * as forwarding from './forwarding.js';
import * as scheduled from './scheduled.js';
import * as thread from './thread.js';
import * as bookmarks from './bookmarks.js';
import * as lastChat from './last-chat.js';
import * as transcripts from './transcripts.js';
import * as webhooks from './webhooks.js';
import * as bots from './bots.js';
import * as onboarding from './onboarding.js';
import * as media from './media.js';
import * as voice from './voice.js';
import * as stickers from './stickers.js';
import * as reports from './reports.js';
import * as push from './push.js';
import * as audit from './audit.js';
import * as health from './health.js';
import * as artifacts from './artifacts.js';
import * as search from './search.js';
import * as features from './features.js';

/**
 * Assemble the flat method surface from every domain module.
 *
 * Modules are spread in dependency order; later spreads win when the same
 * method name is defined in more than one module (a side effect of the split
 * placing shared helpers in multiple files). Canonical modules are therefore
 * listed last for each overlapping domain.
 */
const methods = {
  ...core,
  ...auth,
  ...users,
  ...settings,
  ...profiles,
  ...password,
  ...twofa,
  ...passkeys,
  ...sessions,
  ...security,
  ...relationships,
  ...servers,
  ...members,
  ...roles,
  ...invites,
  ...channelMgmt,
  ...messages,
  ...channels,
  ...reactions,
  ...forwarding,
  ...scheduled,
  ...thread,
  ...bookmarks,
  ...lastChat,
  ...transcripts,
  ...webhooks,
  ...bots,
  ...onboarding,
  ...media,
  ...voice,
  ...stickers,
  ...reports,
  ...push,
  ...audit,
  ...health,
  ...artifacts,
  ...search,
  ...features,
};

// Internal-only bindings that should not be surfaced on the public object.
delete methods.state;

/**
 * The aggregated API client. Live state (`token`, `baseUrl`, ...) is exposed via
 * accessors that read/write the shared `state` object so external mutations
 * (login/register/websocket) are observed by the request machinery in core.js.
 *
 * @type {Object}
 */
const PlexiAPI = {
  ...methods,

  cacheVersion: core.cacheVersion,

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

  // Convenience aliases for public method names used by consumers that differ
  // from the underlying module export names.
  createBotRequest: bots.requestBot,
  updateSettings: settings.setSettingsBulk,
  getChannelSlowmode: channelMgmt.getChannelSlowmode,
  setChannelSlowmode: channelMgmt.setChannelSlowmode,
};

if (typeof window !== "undefined") {
  // Expose to window for cross-chunk access (Vite ESM isolation).
  window.PlexiAPI = PlexiAPI;

  const configEl = typeof document !== 'undefined'
    ? document.getElementById('plexichat-config')
    : null;
  const apiUrl = configEl?.dataset.apiUrl || '';
  const wsUrl = configEl?.dataset.wsUrl || '';
  const defaultServer = configEl?.dataset.defaultServer || '';
  const version = configEl?.dataset.version || '';
  const token = configEl?.dataset.token || '';
  const initialRouteRaw = configEl?.dataset.initialRoute || '';

  if (apiUrl && !window.PLEXICHAT_API_URL) window.PLEXICHAT_API_URL = apiUrl;
  if (wsUrl && !window.PLEXICHAT_WS_URL) window.PLEXICHAT_WS_URL = wsUrl;
  if (defaultServer && !window.PLEXICHAT_DEFAULT_SERVER) {
    window.PLEXICHAT_DEFAULT_SERVER = defaultServer;
  }
  if (version && !window.PLEXICHAT_VERSION) window.PLEXICHAT_VERSION = version;
  if (initialRouteRaw && !window.PLEXICHAT_INITIAL_ROUTE) {
    try {
      window.PLEXICHAT_INITIAL_ROUTE = JSON.parse(initialRouteRaw);
    } catch {
      // Ignore malformed optional route metadata and use the URL instead.
    }
  }

  // Every page must expose the same readiness contract. Suite modules can run
  // before DOMContentLoaded and must never construct requests from a null base.
  if (!window.PLEXICHAT_API_READY) {
    let savedApiUrl = '';
    try {
      savedApiUrl = localStorage.getItem('plexichat_server_url')
        || localStorage.getItem('plexichat_server_address')
        || '';
    } catch {
      // Storage may be blocked; the same-origin fallback remains valid.
    }

    const candidates = [
      apiUrl,
      window.PLEXICHAT_CONFIG?.serverUrl,
      window.PLEXICHAT_API_URL,
      window.PLEXICHAT_DEFAULT_SERVER,
      savedApiUrl,
      window.location.origin,
    ];
    const initialApiUrl = candidates.find((candidate) => {
      if (typeof candidate !== 'string' || !candidate.trim()) return false;
      const value = candidate.trim();
      if (['null', 'undefined'].includes(value.toLowerCase())) return false;
      try {
        // Only accept absolute HTTP(S) server URLs here. Passing a relative
        // value into core.init() would otherwise create malformed bases such
        // as `api/api/v1`; callers that need same-origin use the final origin
        // fallback below.
        const parsed = new URL(value);
        return ['http:', 'https:'].includes(parsed.protocol) && Boolean(parsed.hostname);
      } catch {
        return false;
      }
    }) || window.location.origin;

    window.PLEXICHAT_API_READY = PlexiAPI.init(initialApiUrl, token || null);
  }
}

export { PlexiAPI };
