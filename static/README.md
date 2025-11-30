# Static Assets

This directory contains all static assets for the PlexiChat web client.

## Structure

```
static/
├── css/           # Stylesheets
│   └── style.css  # Main application styles with theming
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
    └── websocket.js # WebSocket gateway client
```

## Loading Order

Scripts are loaded in the following order (defined in templates):

1. `state.js` - Global state initialization
2. `api.js` - API client
3. `ui.js` - UI utilities
4. `websocket.js` - WebSocket client
5. Feature modules (servers, channels, messages, etc.)
6. `app.js` - Main initialization

## Theming

The client supports light/dark themes and custom accent colors. Theme settings are:
- Stored locally in `localStorage` for instant loading
- Synced to cloud via the Settings API for cross-device consistency

See `css/README.md` and `js/README.md` for more details.
