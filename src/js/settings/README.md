# Settings Module

Main settings page module for Plexichat Web Client.

## Structure

```
src/js/settings/
├── index.js             # Main entry point, init(), exports all functions
├── state.js             # Shared state (currentUser, sections, navLinks, currentPasskeys)
├── types.js             # JSDoc @typedef type definitions
├── utils.js             # Utility functions (escapeHtml, showToast, formatDate, etc.)
├── bootstrap.js         # DOMContentLoaded listeners for all sections
├── account/             # Account management
│   ├── index.js         # loadUser(), updateAccountDisplay()
│   ├── delete.js        # setupDeleteAccount()
│   └── data-export.js   # setupDataExport() + helpers
├── profile/             # Profile settings
│   ├── index.js         # setupAvatar(), showAvatarPreviewModal()
│   ├── edit.js          # showEditModal(), handleEditSubmit()
│   └── status.js        # handleStatusSubmit(), handlePresenceSubmit(), copyUserId()
├── security/            # Security settings
│   ├── index.js         # Binds 2FA/passkey event listeners
│   ├── twofa.js         # 2FA functions
│   └── passkeys.js      # WebAuthn passkey management
├── sessions/            # Session management
│   ├── index.js         # loadSessions(), revokeSession(), revokeAllSessions()
│   └── settings.js      # setupSessionSettings()
├── appearance/          # Theme & appearance
│   └── index.js         # setupTheme(), loadSavedTheme()
├── privacy/             # Privacy settings
│   ├── index.js         # initPrivacy()
│   └── toggles.js       # Privacy toggle handlers
├── connection/          # Server connection
│   └── index.js         # loadServerConfig(), checkConnection()
└── feedback/            # Feedback form
    └── index.js         # setupFeedbackForm(), loadFeedbackStatus()
```

## Usage

```javascript
import { init } from './js/settings/index.js';

document.addEventListener('DOMContentLoaded', async () => {
    await init();
});
```

## Key Functions

- `init()` - Main initialization, sets up all sections
- `setupNavigation()` - Handles sidebar navigation
- `setupForms()` - Binds form event handlers
- `loadUser()` - Loads current user from API
- `load2FAStatus()` - Loads 2FA status
- `loadPasskeys()` - Loads registered passkeys
- `loadSessions()` - Loads active sessions
- `loadServerConfig()` - Loads server configuration
- `setupTheme()` - Sets up theme/appearance listeners
- `setupPrivacyToggles()` - Sets up privacy toggles
- `setupFeedbackForm()` - Sets up feedback form