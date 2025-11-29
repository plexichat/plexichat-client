# PlexiChat Web Client

A modern, feature-complete web client for the PlexiChat server.

## Features

- **Authentication**: Login, registration, 2FA support (TOTP & backup codes)
- **Servers**: Create, manage, and delete servers
- **Channels**: Text and voice channel support with categories
- **Messaging**: Send, edit, delete messages with real-time updates
- **Reactions**: Add and remove emoji reactions
- **Relationships**: Friends, friend requests, blocking
- **Presence**: Online status with custom status text and emoji
- **Webhooks**: Create and manage webhooks
- **Real-time**: WebSocket gateway for live updates

## Installation

```bash
pip install -r requirements.txt
```

## Configuration

Copy `.env.example` to `.env` and configure:

```env
API_BASE_URL=http://localhost:8000/api/v1
WS_GATEWAY_URL=ws://localhost:8000/gateway
SECRET_KEY=your-secret-key-here
CLIENT_HOST=127.0.0.1
CLIENT_PORT=5000
DEBUG=true
```

## Running

```bash
python run.py
```

The client will be available at `http://127.0.0.1:5000`

## Project Structure

```
client/
├── app.py              # Flask application & routes
├── api_client.py       # REST API client
├── ws_client.py        # WebSocket gateway client
├── config.py           # Configuration
├── run.py              # Entry point
├── requirements.txt    # Dependencies
├── templates/          # HTML templates
│   ├── base.html
│   ├── login.html
│   ├── register.html
│   ├── app.html
│   └── settings.html
├── static/
│   ├── css/style.css   # Styles
│   └── js/
│       ├── api.js      # Frontend API wrapper
│       ├── app.js      # Main application
│       └── settings.js # Settings page
├── utils/              # Common utilities
│   ├── logger/         # Logging utility
│   ├── config/         # Configuration loader
│   ├── validator/      # Input validation
│   └── version/        # Version parsing
└── docs/
    └── api_reference.md
```

## API Coverage

This client supports all PlexiChat API endpoints:

- Health & Version endpoints
- Authentication (register, login, 2FA, logout)
- User management (profile, presence)
- Servers (CRUD operations)
- Channels (CRUD operations)
- Messages (send, edit, delete, pagination)
- Reactions (add, remove, list)
- Relationships (friends, blocking)
- Webhooks (create, execute, delete)

## Version

Current version: `a.1.0-1`
