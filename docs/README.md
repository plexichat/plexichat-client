# Plexichat Client Documentation

Documentation for the Plexichat web client.

## Contents

| File | Description |
|------|-------------|
| `api_reference.md` | Client-side API reference |
| `client-configuration.md` | Build and runtime configuration |
| `deployment.md` | Production deployment guide (Nginx + Releases) |
| `README.md` | This file |

## Architecture

The Plexichat client is a Vite-built static web application served via Nginx.

```
┌─────────────────────────────────────────────────────────┐
│                      Browser                             │
├─────────────────────────────────────────────────────────┤
│  JavaScript Frontend (HTML/JS/CSS)                       │
│    ├── api.js (REST Client) ──────► Plexichat Server    │
│    ├── websocket.js (WS Client) ──► WebSocket Gateway   │
│    └── Feature Modules                                  │
├─────────────────────────────────────────────────────────┤
│  Nginx (serves static assets)                            │
└─────────────────────────────────────────────────────────┘
```

## Key Features

- Real-time messaging via WebSocket
- Server/guild management
- Direct messages
- Friend system
- Voice/video chat (WebRTC)
- Custom themes
- Cloud-synced settings (IndexedDB + localStorage)
- Mobile responsive
- Fast static asset delivery via Nginx

## Build Process

The client is built using Vite:

1. `npm run build` - Compile TypeScript/JavaScript, bundle modules, optimize assets
2. Output: `dist/` directory with hashed static files
3. Deploy `dist/` to Nginx

## Development

For local development with hot reload:

```bash
npm run dev  # Starts Vite dev server at http://localhost:5173
```

## Related Documentation

- [Server API Documentation](../../plexichat/docs/index.md)
- [Server Features](../../plexichat/docs/features.md)
- [JavaScript Modules](../src/js/)
- [CSS Architecture](../src/css/)
- [HTML Templates](../src/)
