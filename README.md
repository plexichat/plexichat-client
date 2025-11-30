# PlexiChat Web Client

A modern, feature-complete web client for the PlexiChat server.

## Features

### Authentication
- User registration and login
- Two-factor authentication (TOTP)
- Backup codes support
- Session management
- QR code display for 2FA setup

### Servers
- Create, update, and delete servers
- Server icon upload
- Member management (kick, ban, unban)
- Role management
- Invite system
- Audit log viewing

### Channels
- Text and voice channel support
- Channel categories
- Create, update, delete channels
- Pinned messages
- Typing indicators

### Messaging
- Send, edit, delete messages
- File attachments with thumbnails
- Message replies
- Real-time updates via WebSocket
- Message search

### Reactions
- Add and remove emoji reactions
- Reaction counts
- Custom emoji support

### Relationships
- Friends list
- Friend requests (send, accept, decline)
- User blocking

### Presence
- Online status (online, idle, dnd, invisible)
- Custom status text
- Custom status emoji

### Webhooks
- Create and manage webhooks
- Execute webhooks with custom username/avatar

### Media
- Avatar upload
- Server icon upload
- File attachments
- Image thumbnails

### Cloud Settings
- Theme sync across devices
- Accent color sync
- Font size preferences
- Compact mode preference
- Automatic cloud backup of UI settings

## Installation

```bash
pip install -r requirements.txt
```

## Configuration

Copy `.env.example` to `.env` and configure:

```env
# Server connection
API_BASE_URL=http://localhost:8000/api/v1
WS_GATEWAY_URL=ws://localhost:8000/gateway

# Client settings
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
plexichat-client/
├── app.py              # Flask application & routes
├── api_client.py       # REST API client (full coverage)
├── ws_client.py        # WebSocket gateway client
├── config.py           # Configuration
├── run.py              # Entry point
├── requirements.txt    # Dependencies
├── templates/          # HTML templates
│   ├── base.html       # Base template
│   ├── login.html      # Login page with 2FA
│   ├── register.html   # Registration page
│   ├── app.html        # Main application
│   └── settings.html   # User settings
├── static/
│   ├── css/style.css   # Styles
│   └── js/
│       ├── api.js      # Frontend API wrapper
│       ├── app.js      # Main application logic
│       └── settings.js # Settings page logic
└── docs/
    └── api_reference.md
```

## API Coverage

This client supports all PlexiChat API endpoints:

### Health & Status
- `GET /health` - Health check
- `GET /version` - Server version
- `GET /status` - Server status

### Authentication
- `POST /auth/register` - Register
- `POST /auth/login` - Login
- `POST /auth/2fa` - Complete 2FA
- `POST /auth/logout` - Logout
- `POST /auth/2fa/enable` - Enable 2FA
- `POST /auth/2fa/confirm` - Confirm 2FA setup
- `POST /auth/2fa/disable` - Disable 2FA
- `GET /auth/2fa/status` - Get 2FA status
- `GET /auth/sessions` - List sessions
- `DELETE /auth/sessions/{id}` - Revoke session

### Users
- `GET /users/@me` - Get current user
- `PATCH /users/@me` - Update profile
- `POST /users/@me/avatar` - Upload avatar
- `GET /users/{id}` - Get user
- `PUT /users/@me/presence` - Update presence
- `GET /users/{id}/presence` - Get presence

### Servers
- `GET /servers` - List servers
- `POST /servers` - Create server
- `GET /servers/{id}` - Get server
- `PATCH /servers/{id}` - Update server
- `DELETE /servers/{id}` - Delete server
- `POST /servers/{id}/icon` - Upload icon
- `GET /servers/{id}/channels` - List channels
- `POST /servers/{id}/channels` - Create channel
- `GET /servers/{id}/members` - List members
- `PATCH /servers/{id}/members/{id}` - Update member
- `DELETE /servers/{id}/members/{id}` - Kick member
- `PUT /servers/{id}/bans/{id}` - Ban member
- `DELETE /servers/{id}/bans/{id}` - Unban member
- `GET /servers/{id}/bans` - List bans
- `GET /servers/{id}/roles` - List roles
- `POST /servers/{id}/roles` - Create role
- `PATCH /servers/{id}/roles/{id}` - Update role
- `DELETE /servers/{id}/roles/{id}` - Delete role
- `GET /servers/{id}/invites` - List invites
- `GET /servers/{id}/audit-logs` - Audit log
- `GET /servers/{id}/emojis` - List emojis

### Channels
- `GET /channels/{id}` - Get channel
- `PATCH /channels/{id}` - Update channel
- `DELETE /channels/{id}` - Delete channel
- `POST /channels/{id}/invites` - Create invite
- `GET /channels/{id}/pins` - Get pinned messages
- `PUT /channels/{id}/pins/{id}` - Pin message
- `DELETE /channels/{id}/pins/{id}` - Unpin message
- `POST /channels/{id}/typing` - Typing indicator
- `POST /channels/{id}/attachments` - Upload attachment

### Messages
- `GET /channels/{id}/messages` - List messages
- `POST /channels/{id}/messages` - Send message
- `GET /channels/{id}/messages/{id}` - Get message
- `PATCH /channels/{id}/messages/{id}` - Edit message
- `DELETE /channels/{id}/messages/{id}` - Delete message
- `GET /channels/{id}/messages/search` - Search messages

### Reactions
- `PUT /channels/{id}/messages/{id}/reactions/{emoji}` - Add reaction
- `DELETE /channels/{id}/messages/{id}/reactions/{emoji}` - Remove reaction
- `GET /channels/{id}/messages/{id}/reactions` - List reactions
- `GET /channels/{id}/messages/{id}/reactions/{emoji}` - List users

### Relationships
- `GET /relationships/@me` - List relationships
- `POST /relationships` - Send friend request
- `PUT /relationships/{id}/accept` - Accept request
- `DELETE /relationships/{id}` - Remove relationship
- `POST /relationships/block` - Block user

### Webhooks
- `POST /webhooks` - Create webhook
- `GET /webhooks/{id}` - Get webhook
- `DELETE /webhooks/{id}` - Delete webhook
- `POST /webhooks/{id}/{token}` - Execute webhook

### Invites
- `GET /invites/{code}` - Get invite info
- `POST /invites/{code}` - Join server
- `DELETE /invites/{code}` - Delete invite

### User Settings
- `GET /users/@me/settings` - Get all settings
- `GET /users/@me/settings/{key}` - Get specific setting
- `PUT /users/@me/settings/{key}` - Set a setting
- `DELETE /users/@me/settings/{key}` - Delete a setting

### DMs
- `GET /users/@me/channels` - List DM channels
- `POST /users/@me/channels` - Create DM

## WebSocket Events

The client handles these real-time events:

- `MESSAGE_CREATE` - New message
- `MESSAGE_UPDATE` - Message edited
- `MESSAGE_DELETE` - Message deleted
- `MESSAGE_REACTION_ADD` - Reaction added
- `MESSAGE_REACTION_REMOVE` - Reaction removed
- `PRESENCE_UPDATE` - User presence changed
- `GUILD_CREATE` - Joined server
- `GUILD_UPDATE` - Server updated
- `GUILD_DELETE` - Left/deleted server
- `CHANNEL_CREATE` - Channel created
- `CHANNEL_UPDATE` - Channel updated
- `CHANNEL_DELETE` - Channel deleted
- `GUILD_MEMBER_ADD` - Member joined
- `GUILD_MEMBER_UPDATE` - Member updated
- `GUILD_MEMBER_REMOVE` - Member left/kicked
- `RELATIONSHIP_ADD` - Relationship added
- `RELATIONSHIP_REMOVE` - Relationship removed
- `SERVER_STATUS` - Server status change
- `VERSION_CHECK` - Version compatibility

## Version

Current version: `a.1.0-1`
