/**
 * Plexichat Server Management — entry point.
 *
 * The original single-file module grew past maintainable size and is now
 * split into focused parts under modules/servers/parts/. This file keeps the
 * historical `import './servers'` path stable: importing it loads every part
 * in the original evaluation order, so window-global wiring behaves exactly
 * as before.
 */

import './modules/servers/parts/server-join-ui.js';
import './modules/servers/parts/server-list.js';
import './modules/servers/parts/server-channels-menus.js';
import './modules/servers/parts/server-membership.js';
// Server Settings is a rarely-used view. Its modal shell -- and the AutoMod
// editor it owns -- is fetched on first open via the adapter below. Importing
// the editor here as well put ~39 KB of settings-only modules on every chat
// startup even though nothing outside the modal imports them.
import './modules/servers/parts/lazy-server-settings.js';
import './modules/servers/parts/server-roles.js';
import './modules/servers/parts/server-settings-data.js';
import './modules/servers/parts/server-unread-create.js';
import './modules/servers/parts/server-extras.js';

// Re-export the primary actions for ES-module consumers, each from its part.
export { loadServers } from './modules/servers/parts/server-list.js';
export { renderServerList } from './modules/servers/parts/server-list.js';
export { selectServer } from './modules/servers/parts/server-list.js';
export { selectChannel } from './modules/servers/parts/server-channels-menus.js';
export { joinServer } from './modules/servers/parts/server-membership.js';
export { openServerSettings } from './modules/servers/parts/lazy-server-settings.js';
export { createServer } from './modules/servers/parts/server-unread-create.js';
export { handleInviteCode } from './modules/servers/parts/server-unread-create.js';
