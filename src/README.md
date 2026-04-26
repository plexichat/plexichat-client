# Source Files

This directory contains all source files for the Plexichat web client, processed by Vite.

## Structure

```
src/
├── css/           # Stylesheets
│   ├── base/      # Base styles (reset, variables, typography)
│   ├── components/ # UI components (buttons, modals, inputs, etc.)
│   ├── features/  # Feature-specific styles
│   ├── layout/    # Layout styles
│   ├── themes/    # Theme definitions
│   ├── utilities/ # Utility classes
│   └── entry-main.css # Main CSS entry point
└── js/            # JavaScript modules
    ├── api.js     # REST API client
    ├── app.js     # Main application entry point
    ├── channels.js # Channel management
    ├── friends.js  # Friends/relationships
    ├── members.js  # Server member management
    ├── messages.js # Message handling
    ├── servers.js  # Server management
    ├── settings.js # Settings page logic
    ├── state.js    # Application state management
    ├── ui.js       # UI utilities (toasts, modals, themes)
    ├── websocket.js # WebSocket gateway client
    ├── entry-main.js # Shared utilities entry point
    ├── entry-login.js # Login page entry point
    ├── entry-register.js # Register page entry point
    └── entry-settings.js # Settings page entry point
```

## Vite Build

Files in this directory are processed by Vite:
- JavaScript modules are bundled with tree-shaking and minification
- CSS is processed and bundled
- Entry points are defined in `vite.config.js`
- Output goes to `dist/` with hashed filenames

## Loading Order

Scripts are loaded via Vite entry points:
- `entry-main.js` - Shared utilities (api, state, ui, websocket, etc.)
- `app.js` - Main application
- `entry-login.js` - Login page
- `entry-register.js` - Register page
- `entry-settings.js` - Settings page

## Theming

The client supports light/dark themes and custom accent colors. Theme settings are:
- Stored locally in `localStorage` for instant loading
- Synced to cloud via the Settings API for cross-device consistency

See `css/README.md` and `js/README.md` for more details.
