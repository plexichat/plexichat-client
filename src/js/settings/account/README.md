# Settings Account Module

Account management settings including user profile display, account deletion, and data export.

## Files

- **index.js** - Account initialization, user loading, and account display
- **delete.js** - Account deletion functionality
- **data-export.js** - Data export (GDPR/DSAR) functionality

## Exports

### index.js
- `initAccount()` - Initialize account section
- `loadUser()` - Load current user data
- `updateAccountDisplay()` - Update account display with user data
- `currentUser` - Current user state (re-exported from state.js)
- `setCurrentUser()` - Set current user (re-exported from state.js)

### delete.js
- `setupDeleteAccount()` - Initialize delete account functionality

### data-export.js
- `setupDataExport()` - Initialize data export functionality
- `DATA_EXPORT_STATUS_LABELS` - Status label mappings
- `dataExportFormatBytes()` - Format bytes to human readable
- `dataExportFormatDate()` - Format Unix timestamp
- `dataExportSaveBlob()` - Save blob as file download