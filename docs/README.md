# Plexichat Client Documentation

Documentation for the Plexichat web client.

## Contents

| File | Description |
|------|-------------|
| `api_reference.md` | Client-side API reference |
| `README.md` | This file |

## Architecture

The Plexichat client is a Flask-based web application that serves a JavaScript frontend.

```
┌─────────────────────────────────────────────────────────┐
│                      Browser                             │
├─────────────────────────────────────────────────────────┤
│  JavaScript Frontend                                     │
│    ├── api.js (REST Client) ──────► Plexichat Server    │
│    ├── websocket.js (WS Client) ──► WebSocket Gateway   │
│    └── Feature Modules                                  │
├─────────────────────────────────────────────────────────┤
│  Flask Backend (serves static files and templates)      │
└─────────────────────────────────────────────────────────┘
```

## Key Features

- Real-time messaging via WebSocket
- Server/guild management
- Direct messages
- Friend system
- Voice/video chat (WebRTC)
- Custom themes
- Cloud-synced settings
- Mobile responsive

## Related Documentation

- [Server API Documentation](../../plexichat/docs/index.md)
- [Server Features](../../plexichat/docs/features.md)
- [Static Assets](../static/README.md)
- [JavaScript Modules](../static/js/README.md)
- [CSS Architecture](../static/css/README.md)
- [Templates](../templates/README.md)
