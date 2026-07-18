# Settings Appearance Module

Theme and appearance settings including theme, accent color, font size, compact mode, timestamps, sidebar, and layout mode.

## Files

- **index.js** - All appearance settings

## Exports

### index.js
- `setupTheme()` - Initialize all theme/appearance listeners
- `loadSavedTheme()` - Load saved theme from localStorage
- `syncSettingToCloud(key, value)` - Sync setting to cloud

## Settings Handled

- Theme selection (radio buttons)
- Accent color selection (radio buttons)
- Font size (range input)
- Compact mode (checkbox)
- Desktop notifications (checkbox)
- Notification sounds (checkbox)
- Always show timestamps (checkbox)
- Collapsible sidebar (checkbox)
- Layout mode (radio buttons)