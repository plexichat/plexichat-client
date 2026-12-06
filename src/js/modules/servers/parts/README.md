# Server Parts

The `modules/servers/parts/` directory contains extracted sub-modules that implement individual UI panels and data-fetching routines for the server settings modal. Each file was split from the original `servers.js` monolith and is loaded via the parent module's entry point.

## Overview

Each file in `parts/` is responsible for one settings tab or a focused slice of server-management functionality. They are imported by `server-settings-ui.js` (the modal shell) and by each other as needed. Functions are exported both as ES modules and attached to `window` for backward compatibility with non-module page scripts.

## Architecture

```
server-settings-ui.js      — Modal shell, tab switching, imports all parts
server-settings-data.js    — Data-fetching helpers (invites, webhooks, emoji, audit log, etc.)
server-roles.js            — Role CRUD, permission picker modal, realtime server event handlers
server-automod.js          — Automod rule editor (keyword, regex, spam, AI, etc.)
server-membership.js       — Member actions (kick, ban, unban), server update/delete wrappers
server-list.js             — Re-export of hasPermission / AVAILABLE_PERMISSIONS for parts
server-extras.js           — Bots, stickers, and regex builder loaders
server-channels-menus.js   — Channel context menus and settings loaders
server-join-ui.js          — Escape CSS selector helper used across parts
server-unread-create.js    — Unread state creation helpers
```

Most parts import from sibling files and from the parent `modules/servers/` directory. The dependency graph is:

```
server-settings-ui.js
  ├── server-settings-data.js
  ├── server-membership.js
  ├── server-join-ui.js
  ├── server-list.js
  ├── server-automod.js
  ├── server-extras.js
  └── server-roles.js
```

## Key files

| File | Purpose |
|---|---|
| `server-settings-ui.js` | Modal shell with tab navigation; wires each tab to its loader function |
| `server-settings-data.js` | `loadServerInvites()`, `loadServerWebhooks()`, `loadServerEmoji()`, `loadServerAuditLog()`, `loadServerBans()`, `loadOnboardingPresets()`, `createServerWebhook()`, `sendWebhookTestMessage()` |
| `server-roles.js` | `loadServerRoles()`, `openCreateRoleModal()`, `openEditRoleModal()`, `deleteRole()`, `handleServerCreate/Update/Delete()` |
| `server-automod.js` | `loadServerAutomod()`, `saveAutomodRule()`, `editAutomodRule()`, `deleteAutomodRule()`, `resetAutomodEditor()`, `updateAutomodConfigVisibility()` |
| `server-membership.js` | `deleteServer()`, `updateServer()` wrappers; member kick/ban/unban actions |
| `server-extras.js` | `loadServerBots()`, `loadServerStickersForSettings()`, `openRegexBuilder()` |
| `server-channels-menus.js` | Channel settings loading, context menu wiring |
| `server-join-ui.js` | `escapeCssSelector()` — CSS-safe string escaping for dynamic selectors |
| `server-unread-create.js` | Helpers for creating unread state entries |
| `server-list.js` | Re-exports `hasPermission` and `AVAILABLE_PERMISSIONS` for internal use by other parts |

## Usage

### Opening the server settings modal

```js
import { openServerSettings } from './parts/server-settings-ui.js';

openServerSettings(AppState.currentServer);
```

### Tab loading

When a user clicks a tab, the modal handler calls the appropriate loader:

```js
// Tab click triggers:
loadChannelSettings(serverId);   // Channels tab
loadServerRoles(serverId);       // Roles tab
loadServerEmoji(serverId);       // Emoji tab
loadServerAutomod(serverId);     // AutoMod tab
loadServerBans(serverId);        // Moderation tab
loadServerAuditLog(serverId);    // Audit Log tab
loadOnboardingPresets(serverId); // Onboarding tab
```

### Automod rule lifecycle

```js
import { loadServerAutomod, saveAutomodRule, deleteAutomodRule } from './parts/server-automod.js';

// Load existing rules
await loadServerAutomod(serverId);

// Create or update a rule (determined by currentEditingRuleId)
await saveAutomodRule(serverId);

// Delete a rule
await deleteAutomodRule(serverId, ruleId);
```

### Role management

```js
import { loadServerRoles, openCreateRoleModal, deleteRole } from './parts/server-roles.js';

await loadServerRoles(serverId);
openCreateRoleModal(serverId);  // Opens the role-creation modal
await deleteRole(serverId, roleId, roleName);
```

## Related code

- **Parent module**: `modules/servers/server-ui.js` — server list rendering and selection.
- **API layer**: `api/servers.js` — all HTTP endpoints called by these parts (`PlexiAPI.getRoles()`, `PlexiAPI.createServerAutomodRule()`, etc.).
- **Permission catalog**: `modules/servers/permissions.js` — `AVAILABLE_PERMISSIONS` object used by the role permission picker.
- **Global state**: `AppState.roles[serverId]`, `AppState.permissions[serverId]`, `AppState.servers`.
- **UI utilities**: `ui/sanitize.js` — `escapeHtml()` used in template rendering throughout parts.
