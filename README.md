# Plexichat Web Client

A modern web client for the Plexichat server. The client makes direct API calls to the Plexichat server - Flask only serves the frontend and manages sessions.

## Architecture

```
Browser <---> Flask (Frontend/Sessions) <---> Plexichat API Server
         HTML/JS                          Direct API calls from JS
```

- Flask serves HTML templates and manages login sessions
- JavaScript makes direct API calls to the Plexichat server
- WebSocket connects directly to the Plexichat gateway
- IndexedDB caching for instant UI rendering on page load

## Features

- User registration, login, and 2FA with QR code support
- Thread support for organized conversations within channels
- Mention parsing with highlighting and notifications for @user, @role, @everyone, and @here
- Real-time gateway with WebSocket-based instant updates for messages, presence, and events
- Friend requests and relationships with proper user display
- File attachments and media uploads (avatars, attachments)
- Cloud-synced settings (theme, accent color, font size, compact mode)
- Customizable themes (`ocean`, `dark`, `midnight`, `forest`, `light`, `sunset`, `nord`)
- Mobile-responsive layout with hamburger menu
- Voice channels with WebRTC (mute, deafen, speaking detection)
- Video calls with camera toggle
- Screen sharing support
- Message search with real-time results
- Pinned messages management
- Browser and in-app notifications with sounds
- Personal notes (always visible in friends list)
- Dedicated server settings page with roles, invites, bans, audit log
- Feedback submission system
- Privacy settings (DMs, friend requests, activity status)
- Tooltips on all interactive elements
- Compact message display mode
- Message reactions with emoji support
- Full Markdown support (bold, italics, code blocks, etc.)
- Secure OAuth login with PKCE support
- Clickable usernames in messages to view profiles
- Dynamic file upload limits based on user tier
- Visual message editing mode indicator

## Installation

```bash
# Clone the repository
git clone https://gitlab.plexichat.com/plexichat/plexichat-client.git

# Install Python dependencies for the Flask client
pip install -r requirements.txt

# Install Node dependencies if you want to run Playwright tests
npm install
```

## Configuration

Create a `.env` file (optional):

```env
SECRET_KEY=your-secret-key-here
CLIENT_HOST=127.0.0.1
CLIENT_PORT=5000
DEBUG=false
DEFAULT_SERVER_ADDRESS=https://api.plexichat.com
CLIENT_PUBLIC_ORIGIN=https://chat.plexichat.example
```

| Variable                 | Default                 | Description                                               |
| ------------------------ | ----------------------- | --------------------------------------------------------- |
| `SECRET_KEY`             | `dev-secret-key...`     | Flask session encryption key. **Set this in production!** |
| `CLIENT_HOST`            | `127.0.0.1`             | Client bind address                                       |
| `CLIENT_PORT`            | `5000`                  | Client port                                               |
| `DEBUG`                  | `false`                 | Flask debug mode                                          |
| `DEFAULT_SERVER_ADDRESS` | `https://api.plexichat.com` | Pre-filled server address on login page                   |
| `CLIENT_PUBLIC_ORIGIN`   | empty                   | Public browser origin used for OAuth callback URLs and CSRF origin checks behind a reverse proxy |
| `ALLOW_PRIVATE_SERVER_ADDRESS` | `false` in production, `true` in debug | Allow local/private API server addresses in the login form |
| `HIDE_SERVER_ADDRESS_FIELD` | `true`               | Hide the server address field for single-server deployments |

By default the server address field is hidden for single-server deployments. If `HIDE_SERVER_ADDRESS_FIELD=false`, users can change the server address on the auth pages and the choice is stored in the browser.
Set `CLIENT_PUBLIC_ORIGIN` in production so OAuth callbacks and same-origin checks use your public URL instead of forwarded request headers.

## Running

```bash
python run.py
```

The client will be available at `http://127.0.0.1:5000`

## Browser Testing

Install Playwright browsers once after `npm install`:

```bash
npx playwright install
```

Common test commands:

```bash
# Desktop smoke tests
npm test

# Mobile-responsive coverage (Pixel 5 + iPhone 12 projects)
npm run test:mobile
```

To let Playwright start the Flask client automatically, set `START_SERVER=1` and optionally override the port or base URL:

```powershell
$env:START_SERVER = '1'
$env:PLAYWRIGHT_TEST_PORT = '5410'
npx playwright test --project=mobile-chrome
```

Notes:

- `test:mobile` now runs against the default `mobile-chrome` and `mobile-safari` projects declared in `playwright.config.js`.
- The E2E helpers create browser sessions by calling the client's `/session/login` route directly after loading `/login`, which keeps mocked app-shell tests stable across desktop and mobile viewports.
- `TEST_BASE_URL` can point Playwright at an already-running client instead of starting one through `webServer`.
- HTTPS upgrade and HSTS headers are only enabled when `CLIENT_PUBLIC_ORIGIN` is an `https://` origin, so local HTTP dev/Playwright runs stay compatible with WebKit-based mobile tests.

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
│   ├── forgot_password.html
│   ├── reset_password.html
│   ├── app.html
│   └── settings.html
└── static/
    ├── css/main.css    # Modular styles entry point
    └── js/
        ├── api.js      # Direct API client
        ├── websocket.js # WebSocket handler
        ├── state.js    # App state & IndexedDB cache
        ├── app.js      # Main app logic
        ├── servers.js  # Server/channel management
        ├── messages.js # Message handling
        ├── friends.js  # Friend/relationship management
        ├── members.js  # Server member management
        ├── channels.js # Channel operations
        ├── ui.js       # UI utilities (toast, modals, themes)
        ├── settings.js # Settings page
        ├── notifications.js # Browser & in-app notifications
        ├── mobile.js   # Mobile-specific interactions
        └── voice.js    # Voice/video/screen share (WebRTC)
```

## Themes

The client supports multiple themes that can be changed in Settings > Appearance:

- **Ocean** (default)
- **Dark**
- **Midnight**
- **Forest**
- **Light**
- **Sunset**
- **Nord**

Accent colors and font sizes are also customizable and sync to the cloud.

## Version

Application version: `a.1.0-51` (Alpha)

`package.json` is present for Node-based tooling such as Playwright and uses its own package version.
