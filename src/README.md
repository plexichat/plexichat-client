# Source Files

This directory contains all source files for the Plexichat web client, processed by Vite.

## Structure

```
src/
+-- index.html             # Login page (Vite HTML entry)
+-- app.html               # Main application (Vite HTML entry)
+-- register.html          # Registration page (Vite HTML entry)
+-- settings.html          # User settings page (Vite HTML entry)
+-- forgot-password.html   # Password reset request (Vite HTML entry)
+-- reset-password.html    # Password reset confirm (Vite HTML entry)
+-- error.html             # Generic error page (Vite HTML entry)
+-- oauth-callback.html    # OAuth redirect handler (Vite HTML entry)
+-- favicon.svg            # Source favicon (also copied to public/)
+-- robots.txt             # Source robots.txt (also copied to public/)
+-- css/
|   +-- themes/            # Theme definitions
|   +-- utilities/         # Utility classes
|   +-- entry-main.css     # Main CSS entry point
+-- js/
    +-- api.js             # REST API client
    +-- app.js             # Main application logic
    +-- bot-interaction.js # Bot interaction UI handlers
    +-- channels.js        # Channel CRUD operations
    +-- crypto.js          # Cryptography and blind indices helpers
    +-- entry-login.js     # Login HTML page entry script
    +-- entry-main.js      # Main application page HTML entry script
    +-- entry-oauth-callback.js # OAuth login redirect script
    +-- entry-register.js  # Register HTML page entry script
    +-- entry-settings.js  # Settings HTML page entry script
    +-- features.js        # Core capabilities detection
    +-- friends.js         # Friends & relationships manager
    +-- join.js            # Server invites and join handlers
    +-- login.js           # Core login controller logic
    +-- members.js         # Server members interface
    +-- mentions.js        # Mentions & highlighting parsing
    +-- messages.js        # Chat message formatting & handling
    +-- mobile.js          # Mobile layout and touch mechanics
    +-- notifications.js   # Browser & in-app notifications
    +-- servers.js         # Server (guilds) list and operations
    +-- settings-bots.js   # Bot settings configuration
    +-- settings.js        # Account settings controller
    +-- state.js           # Application state & IndexedDB caching
    +-- telemetry.js       # Client telemetry metrics logging
    +-- theme-init.js      # Early theme/layout stylesheet variables injector
    +-- ui.js              # Shared UI components (toasts, modals, themes)
    +-- voice.js           # Voice, video & screen share (WebRTC gateway)
    +-- websocket.js       # Real-time WebSocket connection gateway
```

## Vite Build

Files in this directory are processed by Vite:
- **HTML files** are used as primary entry points. Vite processes them, finds all
  `<script type="module">` and `<link rel="stylesheet">` references, processes and hashes the
  assets, and rewrites the HTML to use the hashed filenames.
- JavaScript modules are bundled with tree-shaking and minification.
- CSS is processed and bundled.
- Output goes to `dist/` with hashed filenames for assets.

## HTML Entry Points

Each `.html` file is a complete, self-contained HTML5 document (no Jinja2 templating).
They were converted from the old `templates/` Jinja2 files as part of the migration to a
static Vite + Nginx-hosted architecture.

Key patterns in each HTML file:
- `<script type="module" src="/js/theme-init.js"></script>` -- **first** script in `<head>`,
  applies theme and layout before render to prevent flash of wrong theme.
- `<script>window.PLEXICHAT_DEFAULT_SERVER = '';</script>` -- plain script at top of `<body>`,
  sets the default API server URL (overridden by `localStorage.plexichat_server_address`).
- `<link rel="stylesheet" href="/css/entry-main.css">` -- main stylesheet.
- Page-specific `<script type="module" src="/js/entry-*.js">` at the bottom of `<body>`.

## Theme Initialisation

`theme-init.js` runs immediately on load (before `DOMContentLoaded`) to:
1. Read `plexichat-theme` and `plexichat-accent` from `localStorage`.
2. Set `data-theme` and `data-layout-mode` attributes on `<html>`.
3. Apply CSS custom properties (`--accent`, `--accent-rgb`, etc.) to the document root.
4. Apply the layout class to `<body>` when it is available.

This prevents the flash of wrong theme or layout that would occur if theme application was
deferred until after the main JS bundle loaded.

## Public Directory

`public/favicon.svg` and `public/robots.txt` are copied verbatim to `dist/` without any
processing. They are served at `/favicon.svg` and `/robots.txt` by Nginx.

The originals also live in `src/` -- `public/` contains copies used by Vite's `publicDir`.

## Theming

The client supports light/dark themes and custom accent colours. Theme settings are:
- Stored locally in `localStorage` for instant loading.
- Synced to cloud via the Settings API for cross-device consistency.

See `css/index.md` and `js/index.md` for more details.
