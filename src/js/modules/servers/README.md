# Server Modules

The `modules/servers/` directory contains the client-side server management layer. It handles server list rendering, channel navigation, permission checks, role management, QR-code-based invite joining, and the server settings modal.

## Overview

This module bridges the raw `PlexiAPI` server endpoints (`api/servers.js`) with the DOM. It owns the server sidebar, channel sidebar, permission checks, and the full server-settings modal (overview, channels, roles, emoji, stickers, invites, webhooks, bots, automod, moderation, audit log, and onboarding tabs).

## Architecture

```
__init__.js            — Barrel export for all public server functions
server-ui.js           — Server list rendering, selection, icon loading, activity dots
channels.js            — Channel list rendering, category grouping, channel selection
server-actions.js      — create/delete/leave/update/join servers, template application
permissions.js         — hasPermission() check, AVAILABLE_PERMISSIONS catalog
qr-scanner.js          — Camera-based QR code scanning for invite links
```

The entry point (`__init__.js`) re-exports the public API of every sibling file so callers can do:

```js
import { loadServers, selectChannel, hasPermission } from './modules/servers/index.js';
```

Server state lives in the global `AppState` object (populated by page-level initialization code). Functions in this module read and write `AppState.servers`, `AppState.channels`, `AppState.currentServer`, `AppState.currentChannel`, `AppState.permissions`, and `AppState.unreadCounts`.

## Key files

| File | Purpose |
|---|---|
| `__init__.js` | Barrel — re-exports all public functions from sibling modules |
| `server-ui.js` | `loadServers()`, `renderServerList()`, `selectServer()`, `updateServerIcon()`, `markServerActivity()` |
| `channels.js` | `loadChannels()`, `renderChannelList()`, `createChannelItem()`, `selectChannel()`, `escapeCssSelector()` |
| `server-actions.js` | `createServer()`, `deleteServer()`, `leaveServer()`, `updateServer()`, `joinServer()`, `handleInviteCode()`, `SERVER_TEMPLATES` |
| `permissions.js` | `hasPermission(serverId, permission)`, `AVAILABLE_PERMISSIONS` catalog |
| `qr-scanner.js` | `ServerQRScanner` object (start/stop/scan), `initServerJoinTabs()` |

## Usage

### Loading and selecting servers

```js
import { loadServers, selectServer } from './modules/servers/index.js';

// Fetch servers from API and render the sidebar
await loadServers();

// Switch to a specific server
selectServer(serverId);

// Return to the home/DM view
selectServer('home');
```

### Channel navigation

```js
import { loadChannels, selectChannel } from './modules/servers/index.js';

// Load and render channel list for a server
await loadChannels(serverId);

// Switch to a channel (loads messages, updates URL, marks as read)
await selectChannel(channelId);
```

### Permission checks

```js
import { hasPermission, AVAILABLE_PERMISSIONS } from './modules/servers/index.js';

if (hasPermission(serverId, 'channels.manage')) {
  // Show "Create Channel" button
}

if (hasPermission(serverId, 'administrator')) {
  // Server owner or full admin — show all controls
}
```

### Server templates

```js
import { SERVER_TEMPLATES, createServer } from './modules/servers/index.js';

// Create a server with the "engineering" template (auto-creates channels)
await createServer('My Team', 'Engineering team server', 'engineering');
```

### QR scanner

```js
import { ServerQRScanner, initServerJoinTabs } from './modules/servers/index.js';

// Initialize the tab UI in the join-server modal
initServerJoinTabs();

// Start scanning (activates camera)
ServerQRScanner.start();

// Stop scanning (releases camera)
ServerQRScanner.stop();
```

## Related code

- **API endpoints**: `api/servers.js` — `getServers()`, `createServer()`, `getServerMembers()`, `getRoles()`, `getServerAutomodRules()`, etc.
- **Server settings modal**: `parts/server-settings-ui.js` — full modal shell with tab wiring for all settings sub-panels.
- **Role management**: `parts/server-roles.js` — role CRUD, permission picker, realtime server create/update/delete handlers.
- **Automod management**: `parts/server-automod.js` — rule editor with keyword, regex, spam, mention, link, emoji, AI moderation types.
- **Member management**: `parts/server-membership.js` — member list loading, kick/ban/unban actions.
- **Global state**: `AppState` object — `AppState.servers`, `AppState.currentServer`, `AppState.channels[serverId]`, `AppState.permissions[serverId]`.
- **Message loading**: `modules/messages/` or page-level `loadMessages()` called from `selectChannel()`.
