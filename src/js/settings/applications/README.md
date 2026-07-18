# Settings Applications Module

Application and bot management including creating, editing, deleting applications, and managing bot tokens.

## Files

- **index.js** - All applications/bot management functionality

## Exports

### index.js
- `loadApplications()` - Load and display applications list
- `showAppForm(app)` - Show create/edit application form
- `editApplication(appId)` - Load and edit application
- `deleteApplication(appId)` - Delete an application
- `showBotToken(appId)` - Display bot token
- `setupApplicationHandlers()` - Bind all event handlers
- `initApplications()` - Initialize applications section

## UI Elements

- Applications list container (`#applications-list`)
- Create application button (`#create-app-btn`)
- Application form container (`#app-form-container`)
- Application form (`#app-form`)
- Bot token container (`#app-token-container`)
- Token display (`#bot-token-value`)
- Copy/reveal/regenerate token buttons