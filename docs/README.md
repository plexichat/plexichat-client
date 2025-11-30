# Documentation

Technical documentation for the PlexiChat web client.

## Contents

| Document | Description |
|----------|-------------|
| `api_reference.md` | Client-side API reference |

## Quick Links

- [Main README](../README.md) - Project overview and setup
- [Static Assets](../static/README.md) - CSS and JavaScript
- [Templates](../templates/README.md) - HTML templates
- [API Reference](api_reference.md) - API client documentation

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     PlexiChat Client                         │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐     │
│  │   Flask     │    │   Browser   │    │  WebSocket  │     │
│  │   Server    │    │     JS      │    │   Client    │     │
│  └──────┬──────┘    └──────┬──────┘    └──────┬──────┘     │
│         │                  │                   │            │
│         │    Templates     │    Direct API     │   Events   │
│         ▼                  ▼                   ▼            │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                  PlexiChat Server                    │   │
│  │              (FastAPI + WebSocket)                   │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

## Key Concepts

### Direct API Mode

The client makes direct REST API calls from the browser to the FastAPI server, bypassing Flask for data operations. Flask only serves:
- HTML templates
- Static assets
- Session management (login/logout)

### Real-time Updates

WebSocket connection provides real-time events:
- New messages
- Presence updates
- Server/channel changes
- Friend requests

### Cloud Settings

User preferences sync across devices via the Settings API:
- Theme (dark/light)
- Accent color
- Font size
- Compact mode

### Caching Strategy

1. **IndexedDB** - Persistent cache for user data
2. **In-memory** - Short-lived cache for API responses
3. **localStorage** - Theme settings for instant load

## Development

### Running Locally

```bash
# Install dependencies
pip install -r requirements.txt

# Configure environment
cp .env.example .env
# Edit .env with your settings

# Run the client
python run.py
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `API_BASE_URL` | `http://localhost:8000/api/v1` | Server API URL |
| `WS_GATEWAY_URL` | `ws://localhost:8000/gateway` | WebSocket URL |
| `SECRET_KEY` | (required) | Flask session key |
| `CLIENT_HOST` | `127.0.0.1` | Client bind address |
| `CLIENT_PORT` | `5000` | Client port |
| `DEBUG` | `true` | Debug mode |

### File Structure

```
plexichat-client/
├── app.py              # Flask application
├── api_client.py       # Python API client (for Flask proxy)
├── ws_client.py        # Python WebSocket client
├── config.py           # Configuration
├── run.py              # Entry point
├── requirements.txt    # Dependencies
├── static/             # CSS, JavaScript
├── templates/          # HTML templates
├── docs/               # Documentation
└── utils/              # Shared utilities (submodule)
```
