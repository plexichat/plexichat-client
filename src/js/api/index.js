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

import { PlexiAPI } from './facade.js';

import * as core from './core.js';
import * as auth from './auth.js';
import * as users from './users.js';
import * as profiles from './profiles.js';
import * as settings from './settings.js';
import * as password from './password.js';
import * as twofa from './twofa.js';
import * as passkeys from './passkeys.js';
import * as sessions from './sessions.js';
import * as devices from './devices.js';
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
import * as channelBookmarks from './channel-bookmarks.js';
import * as snippets from './snippets.js';
import * as reminders from './reminders.js';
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

// Constant guard tables used by the API-base discovery filter below. The
// filter runs once per candidate; build these once instead of allocating a
// fresh array literal inside the callback for every candidate.
const NULLISH_URL_TOKENS = ['null', 'undefined'];
const SERVER_URL_PROTOCOLS = ['http:', 'https:'];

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
  ...devices,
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
  ...channelBookmarks,
  ...snippets,
  ...reminders,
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
 * Populate the shared facade instance (defined in ./facade.js so core.js
 * can reference it without an import cycle). Descriptors are copied one by
 * one instead of Object.assign-ed so the live-state accessors already on
 * the facade are never invoked during assembly.
 */
for (const name of Object.keys(methods)) {
  Object.defineProperty(PlexiAPI, name, {
    value: methods[name],
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
PlexiAPI.cacheVersion = core.cacheVersion;

// Convenience aliases for public method names used by consumers that differ
// from the underlying module export names.
PlexiAPI.createBotRequest = bots.requestBot;
PlexiAPI.updateSettings = settings.setSettingsBulk;
PlexiAPI.getChannelSlowmode = channelMgmt.getChannelSlowmode;
PlexiAPI.setChannelSlowmode = channelMgmt.setChannelSlowmode;

/**
 * The aggregated API client is the shared facade from ./facade.js, now
 * populated with the assembled domain methods above. It is re-exported so
 * existing consumers (`api.js`, page bundles) keep working unchanged.
 *
 * @type {Object}
 */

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
      if (typeof candidate !== 'string') return false;
      const value = candidate.trim();
      if (!value) return false;
      if (NULLISH_URL_TOKENS.includes(value.toLowerCase())) return false;
      try {
        // Only accept absolute HTTP(S) server URLs here. Passing a relative
        // value into core.init() would otherwise create malformed bases such
        // as `api/api/v1`; callers that need same-origin use the final origin
        // fallback below.
        const parsed = new URL(value);
        return SERVER_URL_PROTOCOLS.includes(parsed.protocol) && Boolean(parsed.hostname);
      } catch {
        return false;
      }
    }) || window.location.origin;

    window.PLEXICHAT_API_READY = PlexiAPI.init(initialApiUrl, token || null);
  }
}

export { PlexiAPI };
