# Settings Modules

The `modules/settings/` directory contains the user-facing settings page. It manages profile editing, session/passkey management, theme configuration, voice settings, and the settings page initialization lifecycle.

## Overview

This module is the client-side implementation of the `/settings` page. It initializes the settings modal, sets up navigation between sections (Account, Profile, Sessions, Privacy, Appearance, Voice, etc.), loads user data, and wires form submissions to `PlexiAPI` endpoints.

## Architecture

```
__init__.js            — Barrel export for all settings functions
settings-ui.js         — Page initialization, tab navigation, form handlers, server config
settings-profile.js    — Profile editing, 2FA enable/disable, presence, account display
settings-sessions.js   — Session list, session revoke, passkey CRUD, WebAuthn helpers
settings-voice.js      — Voice input/output device selection, voice settings UI
theme-config.js        — Theme loading, theme setup, appearance preferences
```

The entry point (`__init__.js`) re-exports the public API so callers can do:

```js
import { init, loadUser, loadSessions } from './modules/settings/index.js';
```

## Key files

| File | Purpose |
|---|---|
| `__init__.js` | Barrel — re-exports all public functions from sibling modules |
| `settings-ui.js` | `init()`, `setupNavigation()`, `setupForms()`, `setupDeleteAccount()`, `setupLogout()`, `setupAvatar()`, `loadServerConfig()`, `checkConnection()`, `setupDataExport()` |
| `settings-profile.js` | `loadUser()`, `updateAccountDisplay()`, `load2FAStatus()`, `startEnable2FA()`, `doEnable2FA()`, `showDisable2FA()`, `showEditModal()`, `showPasswordModal()`, `handleEditSubmit()`, `handlePresenceSubmit()` |
| `settings-sessions.js` | `loadSessions()`, `revokeSession()`, `loadPasskeys()`, `revokePasskey()`, `renamePasskey()`, `base64urlToBuffer()`, `bufferToBase64url()`, `formatDate()`, `parseUserAgent()` |
| `settings-voice.js` | `setupVoiceSettings()` — voice input/output device selection UI |
| `theme-config.js` | `loadSavedTheme()`, `setupTheme()` — theme persistence and application |

## Usage

### Page initialization

```js
import { init } from './modules/settings/index.js';

// Called when the settings page loads. Sets up navigation, forms, loads user data.
await init();
```

### Loading user data

```js
import { loadUser, load2FAStatus } from './modules/settings/index.js';

// Fetch current user profile and populate the form
await loadUser();

// Load 2FA status and show enable/disable controls
await load2FAStatus();
```

### Session management

```js
import { loadSessions, revokeSession } from './modules/settings/index.js';

// List all active sessions
const sessions = await loadSessions();

// Revoke a specific session
await revokeSession(sessionId);
```

### Passkey management

```js
import { loadPasskeys, revokePasskey, renamePasskey } from './modules/settings/index.js';

// List registered passkeys
const passkeys = await loadPasskeys();

// Rename a passkey
await renamePasskey(passkeyId, 'Work Laptop');

// Remove a passkey
await revokePasskey(passkeyId);
```

### Theme configuration

```js
import { loadSavedTheme, setupTheme } from './modules/settings/index.js';

// Apply the user's saved theme on page load
loadSavedTheme();

// Initialize theme picker UI
setupTheme();
```

### Data export (GDPR)

```js
import { setupDataExport } from './modules/settings/index.js';

// Initialize the data export section with download/cancel handlers
setupDataExport();
```

## Related code

- **API endpoints**: `api/users.js` — `getMe()`, `updateMe()`, `deleteAccount()`, `requestDataExport()`, `downloadDataExport()`.
- **Settings API**: `api/settings.js` — `getSettings()`, `setSetting()` (coalesced writes), `getMessagingSettings()`.
- **Auth API**: `api/auth.js` — `logout()`, `refreshToken()`, `verify2FA()`.
- **Password API**: `api/password.js` — password change endpoints.
- **2FA API**: `api/twofa.js` — `enable2FA()`, `disable2FA()`, `get2FABackupCodes()`.
- **Passkey API**: `api/passkeys.js` — WebAuthn registration and management.
- **Session API**: `api/sessions.js` — session listing and revocation.
- **Security API**: `api/security.js` — security-related endpoints.
- **Voice settings**: voice device enumeration and selection wired through `api/voice.js`.
- **Theme system**: CSS custom properties set by `theme-config.js`, consumed by the global stylesheet.
