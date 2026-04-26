# Themes CSS Module

This directory contains theme-specific style overrides for Plexichat's two layout modes.

## Layout Modes

Plexichat supports two distinct layout modes that control the overall UI structure and density:

### Classic Mode (`theme-classic`)
- Compact, information-dense layout
- Darker color scheme with vibrant accents
- Smaller UI elements to fit more content
- Icon-heavy navigation
- Traditional chat-style message layout
- Server icons prominent in sidebar
- Suitable for gaming communities
- Similar to Discord aesthetic

### Next Mode (`theme-next`)
- Clean, minimal design with generous whitespace
- Subtle shadows and rounded corners
- Professional color palette
- Larger text, better readability
- Sidebar navigation with icons + text labels
- Card-based message layout
- Floating action buttons
- Members sidebar hidden by default
- Suitable for workplace/enterprise use
- Similar to Slack/Teams aesthetic

## Files

### classic.css
Overrides for Classic layout mode:
- Compact spacing
- Dense message layout
- Icon-focused navigation
- Gaming-oriented visual treatment

### next.css
Overrides for Next layout mode:
- Generous spacing
- Card-based layouts
- Text labels on navigation
- Professional visual treatment
- Enhanced accessibility

## Color Themes

Independent of layout mode, Plexichat supports multiple color themes:
- Dark (default)
- Light
- Midnight
- Forest
- Ocean
- Sunset
- Nord

Color themes are applied via `[data-theme="themename"]` attribute on the document root and work with both layout modes.

## Usage

Layout mode is applied via class on `<body>`:
- `<body class="theme-classic">` for Classic mode
- `<body class="theme-next">` for Next mode

The layout mode preference is stored in cloud settings and synced across devices.

## Combining Themes

Users can combine any layout mode with any color theme:
- Classic + Dark
- Classic + Ocean
- Next + Light
- Next + Nord
- etc.

This provides maximum customization flexibility.
