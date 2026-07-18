# Settings Sessions Module

Session management including viewing active sessions, revoking sessions, and session settings.

## Files

- **index.js** - Session listing and revocation
- **settings.js** - Session settings (duration, extend, remember device)

## Exports

### index.js
- `loadSessions()` - Load and display active sessions
- `revokeSession(sessionId)` - Revoke a specific session
- `revokeAllSessions()` - Revoke all other sessions
- `setupRevokeAllSessions()` - Bind revoke all button

### settings.js
- `setupSessionSettings()` - Initialize session settings (duration, extend on activity, remember device, message request filtering, server invite privacy)