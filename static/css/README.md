# PlexiChat CSS Architecture

This directory contains the modular CSS architecture for the PlexiChat web client.

## Structure

```
css/
├── main.css              # Main entry point - imports all modules
├── base/                 # Foundation styles
│   ├── reset.css         # CSS reset/normalize
│   ├── variables.css     # CSS custom properties
│   └── typography.css    # Font and text styles
├── components/           # Reusable UI components
│   ├── buttons.css       # Button styles
│   ├── inputs.css        # Form inputs
│   ├── modals.css        # Modal dialogs
│   ├── cards.css         # Card components
│   ├── avatars.css       # Avatar styles
│   ├── badges.css        # Badges and indicators
│   ├── tooltips.css      # Tooltip styles
│   ├── context-menu.css  # Right-click menus
│   ├── emoji-picker.css  # Emoji picker
│   └── toast.css         # Toast notifications
├── layout/               # Page structure
│   ├── grid.css          # Grid utilities
│   ├── sidebar.css       # Sidebar layouts
│   ├── header.css        # Header styles
│   ├── main-content.css  # Main content area
│   └── user-panel.css    # User panel and voice
├── features/             # Feature-specific styles
│   ├── messages.css      # Message display
│   ├── channels.css      # Channel list
│   ├── servers.css       # Server list
│   ├── members.css       # Member list
│   ├── friends.css       # Friends list
│   ├── voice.css         # Voice/video
│   └── settings.css      # Settings page
├── themes/               # Layout mode themes
│   ├── classic.css       # Gaming-focused layout
│   └── next.css          # Professional layout
└── utilities/            # Helper styles
    ├── animations.css    # Keyframes
    ├── helpers.css       # Utility classes
    └── responsive.css    # Media queries
```

## Theme System

### Layout Modes
PlexiChat supports two layout modes:
- **Classic** (`theme-classic`): Compact, gaming-focused
- **Next** (`theme-next`): Spacious, professional

Apply via class on `<body>`:
```html
<body class="theme-classic">
<body class="theme-next">
```

### Color Themes
Independent of layout mode, color themes are applied via `data-theme` attribute:
- dark, light, midnight, forest, ocean, sunset, nord

```html
<html data-theme="ocean">
```

### Combining Themes
Users can combine any layout mode with any color theme:
- Classic + Dark
- Next + Ocean
- etc.

## CSS Variables

Key variables defined in `base/variables.css`:
- `--bg-primary`, `--bg-secondary`, `--bg-tertiary`, `--bg-hover`
- `--text-primary`, `--text-secondary`, `--text-muted`
- `--accent`, `--accent-hover`
- `--success`, `--warning`, `--error`
- `--space-xs` through `--space-2xl`
- `--radius`, `--radius-lg`, etc.

## Usage

Include `main.css` in your HTML:
```html
<link rel="stylesheet" href="/static/css/main.css">
```

Or for legacy support, the original `style.css` is still available.

## Development

When adding new styles:
1. Identify the appropriate module
2. Add styles to that module
3. Use CSS variables for colors and spacing
4. Test in both layout modes
5. Test responsive behavior

## Migration from style.css

The original monolithic `style.css` has been split into these modules. Both files are available during the transition period.
