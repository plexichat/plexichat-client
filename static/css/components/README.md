# Components CSS Module

This directory contains styles for reusable UI components used throughout PlexiChat.

## Files

### buttons.css
Button styles including:
- Primary, secondary, danger variants
- Size modifiers (small, full-width)
- Icon buttons
- Button groups

### inputs.css
Form input styles:
- Text inputs, textareas, selects
- Password input with toggle
- Server address input with test button
- Focus states and validation styles

### modals.css
Modal dialog styles:
- Overlay backdrop
- Modal content container
- Header, body, footer sections
- Size variants (default, large, fullscreen)
- Close button

### cards.css
Card component styles:
- Settings cards
- Account cards
- Profile cards
- Card headers and footers

### avatars.css
Avatar and presence indicator styles:
- User avatars (various sizes)
- Server icons
- Presence dots (online, idle, dnd, offline)
- Avatar wrappers with status indicators

### badges.css
Badge styles:
- Notification badges
- Role badges
- Owner badges
- Status badges

### tooltips.css
Tooltip styles:
- Positioning
- Animation
- Arrow indicators

### context-menu.css
Right-click context menu styles:
- Menu container
- Menu items
- Separators
- Danger items

### emoji-picker.css
Emoji picker component:
- Picker container
- Category headers
- Emoji grid
- Custom emoji support

### toast.css
Toast notification styles:
- Container positioning
- Toast variants (success, error, warning, info)
- Animation (slide in/out)

## Usage

Components are imported after base styles in `main.css`. They use CSS variables from `base/variables.css` for consistent theming.

## Customization

Components respect theme variables, so changing the theme automatically updates component colors. Layout mode (Next/Classic) may adjust component sizing and spacing.
