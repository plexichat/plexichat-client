# PlexiChat Web Client

A modern web client for the PlexiChat server. The client makes direct API calls to the PlexiChat server - Flask only serves the frontend and manages sessions.

## Architecture

```
Browser <---> Flask (Frontend/Sessions) <---> PlexiChat API Server
         HTML/JS                          Direct API calls from JS
```

- Flask serves HTML templates and manages login sessions
- JavaScript makes direct API calls to the PlexiChat server
- WebSocket connects directly to the PlexiChat gateway

## Features

- User registration, login, and 2FA
- Server and channel management
- Real-time messaging via WebSocket
- Friend requests and relationships
- File attachments and media
- Cloud-synced settings
- Customizable themes

## Installation

```bash
pip install -r requirements.txt
```

## Configuration

Copy `.env.example` to `.env`:

```env
SECRET_KEY=your-secret-key-here
CLIENT_HOST=127.0.0.1
CLIENT_PORT=5000
DEBUG=true
```

The server address is configured in the login page and stored in the browser.

## Running

```bash
python run.py
```

The client will be available at `http://127.0.0.1:5000`

## Project Structure

```
plexichat-client/
├── app.py              # Flask app (frontend only)
├── config.py           # Configuration
├── run.py              # Entry point
├── requirements.txt    # Dependencies
├── templates/          # HTML templates
│   ├── base.html
│   ├── login.html
│   ├── register.html
│   ├── app.html
│   └── settings.html
└── static/
    ├── css/style.css
    └── js/
        ├── api.js      # Direct API client
        ├── websocket.js # WebSocket handler
        ├── state.js    # App state & cache
        ├── app.js      # Main app logic
        └── settings.js # Settings page
```

## Version

Current version: `a.1.0-1`
