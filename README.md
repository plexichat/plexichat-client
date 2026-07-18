# Plexichat Web Client

[![dev pipeline status](https://gitlab.plexichat.com/plexichat/plexichat-client/-/badges/dev/pipeline.svg)](https://gitlab.plexichat.com/plexichat/plexichat-client/container_registry/2)
[![master pipeline status](https://gitlab.plexichat.com/plexichat/plexichat-client/-/badges/master/pipeline.svg)](https://gitlab.plexichat.com/plexichat/plexichat-client/container_registry/2)
[![release](https://gitlab.plexichat.com/plexichat/plexichat-client/-/badges/release.svg)](https://gitlab.plexichat.com/plexichat/plexichat-client/-/releases)
[![tag](https://img.shields.io/gitlab/v/tag/plexichat%2Fplexichat-client?gitlab_url=https://gitlab.plexichat.com)](https://gitlab.plexichat.com/plexichat/plexichat-client/-/tags)
[![issues](https://img.shields.io/gitlab/issues/open/plexichat%2Fplexichat-client?gitlab_url=https://gitlab.plexichat.com)](https://gitlab.plexichat.com/plexichat/plexichat-client/-/issues)

A modern web client for the Plexichat server built with Vite and served via Nginx. The client makes direct API calls to the Plexichat server.

> **Quick Deploy**: No build needed! Download pre-built releases from the [Releases page](https://gitlab.plexichat.com/plexichat/plexichat-client/-/releases) and extract to Nginx. See [Deployment Guide](docs/deployment.md) for step-by-step instructions.

## Architecture

```
Browser <---> Nginx (Static Assets) <---> Plexichat API Server
         HTML/JS/CSS (built)          Direct API calls from JS
```

- Nginx serves static HTML, JavaScript, and CSS assets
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

## Build System

This project uses [Vite](https://vitejs.dev/) as its build tool for fast development and optimized production builds.

### Why Vite?

- Lightning-fast Hot Module Replacement (HMR)
- Optimized production builds with Rollup
- Native ES modules support
- Built-in TypeScript support
- Efficient code splitting

### Development Workflow

Start the development server with hot reload:

```bash
npm run dev
```

The development server will start at `http://localhost:5173` (default Vite port).

### Production Build

Build for production:

```bash
npm run build
```

This creates an optimized build in the `dist/` directory with:
- Minified JavaScript and CSS
- Code splitting for optimal loading
- Asset optimization and hashing
- Source maps for debugging

### Preview Production Build

Preview the production build locally:

```bash
npm run preview
```

### Build Configuration

Vite configuration is in `vite.config.js`. Key settings:

- **Entry Points**: Multiple entry points for different pages (login, main app, settings)
- **Output Directory**: `dist/`
- **Asset Handling**: Automatic optimization for images, fonts, and other assets
- **CSS Processing**: PostCSS with autoprefixer
- **Code Splitting**: Automatic chunking for optimal loading

### Build Scripts

Available npm scripts:

- `npm run dev` - Start development server with HMR
- `npm run build` - Create production build
- `npm run preview` - Preview production build locally
- `npm run test` - Run Playwright tests on Chromium
- `npm run test:mobile` - Run mobile-responsive tests
- `npm run test:ui` - Run tests with Playwright UI
- `npm run test:headed` - Run tests in headed mode
- `npm run test:debug` - Debug tests with Playwright inspector

## Installation

```bash
# Clone the repository
git clone https://gitlab.plexichat.com/plexichat/plexichat-client.git

# Install Node dependencies
npm install
```

## Configuration

Plexichat Client is a static application. Configuration is loaded dynamically at runtime from `/config.js` (populating `window.PLEXICHAT_CONFIG`), which allows changing settings without rebuilding the client.

### Runtime Configuration (`config.js`)

The configuration file `/config.js` is served from the Nginx document root and contains:

```javascript
window.PLEXICHAT_CONFIG = {
  serverUrl: 'https://api.plexichat.com', // Pre-filled server URL
  hideServerField: true,                  // Hide server address input for single-server setups
  defaultTheme: 'ocean'                   // Default visual theme
};
```

During Docker deployments, this file can be mounted dynamically as a volume (e.g., `./docker/runtime/client-config.js:/usr/share/nginx/html/config.js:ro`).

### API Proxy Configuration in Nginx

To route API and Gateway WebSocket connections on a single domain setup:

```nginx
location /api/ {
    proxy_pass https://api.plexichat.com;
}
```

## Running

### Development Mode

Start the Vite development server with hot module replacement:

```bash
npm run dev
```

The Vite dev server will be available at `http://localhost:5173`

### Production Mode

For production deployment, build the static assets:

```bash
npm run build
```

This creates an optimized build in the `dist/` directory. Serve these static files with Nginx:

```nginx
server {
    listen 80;
    server_name chat.example.com;
    root /path/to/plexichat-client/dist;

    location / {
        try_files $uri /index.html;
    }

    location ~\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

### Automated Releases

When you tag a commit with a version number (e.g., `a.1.0-62`), GitLab CI automatically:

1. Builds the production assets with Vite
2. Creates a GitLab Release with the `dist/` archive as a downloadable artifact
3. Makes the build available on the [Releases page](../../releases)

**To deploy from a release:**

```bash
# Download the dist.zip artifact from GitLab Releases
# Extract to your Nginx root
unzip dist.zip -d /path/to/nginx/root

# Restart Nginx
sudo systemctl restart nginx
```

No local build required--just download the pre-built artifacts!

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

Playwright tests point to a running Vite dev server or production build. Configure via environment variables:

```bash
# Use custom base URL (default: http://127.0.0.1:5173 for dev, http://127.0.0.1:5000 for preview)
export TEST_BASE_URL=http://localhost:3000
npm test
```

Notes:

- `test:mobile` runs against the default `mobile-chrome` and `mobile-safari` projects declared in `playwright.config.js`.
- `TEST_BASE_URL` points Playwright at a running client (dev server or preview build).
- For local development, start `npm run dev` in one terminal and `npm test` in another.

## Project Structure

```
plexichat-client/
+-- vite.config.js      # Vite build configuration
+-- package.json        # Node dependencies and scripts
+-- playwright.config.js # E2E test configuration
+-- dist/               # Production build output (generated by Vite)
+-- src/                # Source files
|   +-- index.html      # Login page entry
|   +-- app.html        # Main app entry
|   +-- register.html   # Registration page
|   +-- settings.html   # Settings page
|   +-- forgot-password.html
|   +-- reset-password.html
|   +-- error.html
|   +-- oauth-callback.html
|   +-- css/            # Stylesheets
|   +-- js/             # JavaScript modules
|       +-- api.js      # Direct API client
|       +-- websocket.js # WebSocket handler
|       +-- state.js    # App state & IndexedDB cache
|       +-- app.js      # Main app logic
|       +-- servers.js  # Server/channel management
|       +-- messages.js # Message handling
|       +-- friends/    # Friend/relationship management (ES modules)
        |   +-- index.js       # Main entry, initFriendModalTabs, loadRelationships, renderFriendsList
        |   +-- types.js       # Shared JSDoc @typedef
        |   +-- qr.js          # QRScanner, generateFriendQRCode
        |   +-- lists/         # Friend list rendering
        |   |   +-- friends.js # createFriendItem
        |   |   +-- requests.js # createFriendRequestItem, createOutgoingRequestItem
        |   |   +-- dms.js     # loadDMChannels
        |   |   +-- blocked.js # createBlockedItem
        |   |   +-- self.js    # createSelfItem
        |   +-- notes/         # Personal notes
        |   |   +-- index.js   # openPersonalNotes, loadPersonalNotes, getPersonalNotes, savePersonalNotes
        |   |   +-- cloud.js   # loadPersonalNotesFromCloud, sendPersonalNote
        |   |   +-- render.js  # createNoteHTML, setupNoteEventHandlers, startEditNote, deleteNote
        |   +-- actions/       # Friend actions
        |   |   +-- requests.js # sendFriendRequest, accept/decline/cancelFriendRequest
        |   |   +-- friendship.js # removeFriend
        |   |   +-- blocking.js # blockUser, unblockUser
        |   |   +-- dm.js      # openDM
        |   +-- profile/       # User profile
        |   |   +-- index.js   # showUserProfile, loadUserInfo
        |   +-- events/        # WebSocket event handlers
        |   |   +-- index.js   # handleRelationshipAdd/Remove, handlePresenceUpdate, formatStatusText
        |   +-- context-menu.js # showFriendContextMenu, showReportUserModal, submitUserReport
|       +-- members.js  # Server member management
|       +-- channels.js # Channel operations
|       +-- ui.js       # UI utilities (toast, modals, themes)
|       +-- settings.js # Settings page
|       +-- notifications.js # Browser & in-app notifications
|       +-- mobile.js   # Mobile-specific interactions
|       +-- voice.js    # Voice/video/screen share (WebRTC)
+-- public/             # Static assets (copied to dist root)
|   +-- favicon.svg
|   +-- robots.txt
+-- tests/              # Test suites
|   +-- e2e/            # Playwright end-to-end tests
+-- nginx.conf.example  # Example Nginx configuration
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

Application version: `a.1.0-110` (Alpha)

`package.json` is present for Node-based tooling such as Playwright and uses its own package version.
