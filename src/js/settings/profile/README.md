# Settings Profile Module

Profile settings including avatar management, profile editing, and status/presence.

## Files

- **index.js** - Avatar setup and preview modal
- **edit.js** - Edit modal for username, email, password
- **status.js** - Custom status and presence handling

## Exports

### index.js
- `setupAvatar()` - Initialize avatar functionality
- `showAvatarPreviewModal(file)` - Show avatar crop/preview modal
- `updateAccountDisplay()` - Update account display
- `currentUser` - Current user state (re-exported from state.js)

### edit.js
- `showEditModal(field)` - Show edit modal for field
- `showPasswordModal()` - Show password change modal
- `handleEditSubmit(e)` - Handle edit form submission

### status.js
- `handleStatusSubmit(e)` - Handle custom status form
- `handlePresenceSubmit(e)` - Handle presence form
- `copyUserId()` - Copy user ID to clipboard