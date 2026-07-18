# Settings Privacy Module

Privacy settings including telemetry, default DM behavior, and various privacy toggles.

## Files

- **index.js** - Main entry point
- **toggles.js** - Privacy toggle handlers

## Exports

### index.js
- `initPrivacy()` - Initialize privacy section
- `setupPrivacyToggles()` - Bind privacy toggle listeners
- `setupDefaultDMSettings()` - Initialize default DM behavior
- `setupTelemetrySettings()` - Initialize telemetry settings

### toggles.js
- `setupPrivacyToggles()` - Bind privacy toggle listeners
- `setupDefaultDMSettings()` - Initialize default DM behavior
- `setupTelemetrySettings()` - Initialize telemetry settings

## Settings Handled

- Allow DMs from server members
- Allow friend requests
- Show activity status
- Read receipts
- Typing indicators
- Compact messages
- Show online status
- Profile visibility
- Default DM behavior
- Fixed DM ID
- Telemetry (send usage data)