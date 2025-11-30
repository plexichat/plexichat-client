# CSS Styles

Main stylesheet for the PlexiChat web client.

## Files

- `style.css` - Complete application styles

## Theming System

The client uses CSS custom properties (variables) for theming:

### Theme Variables

```css
:root {
  --bg-primary: #1a1a2e;      /* Main background */
  --bg-secondary: #16213e;    /* Sidebar/panel background */
  --bg-tertiary: #0f3460;     /* Input/card background */
  --text-primary: #eee;       /* Main text color */
  --text-secondary: #aaa;     /* Muted text */
  --accent: #e94560;          /* Accent color (customizable) */
  --accent-hover: #ff6b6b;    /* Accent hover state */
}
```

### Theme Modes

Two built-in themes controlled via `data-theme` attribute on `<html>`:

- `dark` (default) - Dark background with light text
- `light` - Light background with dark text

### Accent Colors

Users can customize the accent color. Available presets:
- `#e94560` - Red (default)
- `#4ade80` - Green
- `#60a5fa` - Blue
- `#a78bfa` - Purple
- `#fbbf24` - Yellow
- `#f472b6` - Pink

### Applying Themes

Themes are applied via JavaScript:

```javascript
// Apply theme
document.documentElement.setAttribute('data-theme', 'dark');

// Apply accent color
document.documentElement.style.setProperty('--accent', '#e94560');
```

## Layout Structure

The app uses a three-column layout:

```
┌─────────┬──────────────┬─────────────────────────────┐
│ Server  │   Channel    │         Messages            │
│  List   │    List      │                             │
│  72px   │   240px      │         flex: 1             │
│         │              │                             │
│         │              ├─────────────────────────────┤
│         │              │      Message Input          │
└─────────┴──────────────┴─────────────────────────────┘
```

## Responsive Design

- Mobile breakpoint: 768px
- Sidebar collapses on mobile
- Touch-friendly tap targets (44px minimum)

## Component Classes

### Buttons
- `.btn` - Base button
- `.btn-primary` - Primary action
- `.btn-secondary` - Secondary action
- `.btn-danger` - Destructive action
- `.btn-small` - Compact button

### Forms
- `.form-group` - Form field container
- `.form-input` - Text input
- `.form-label` - Input label
- `.error-message` - Validation error

### Messages
- `.message` - Message container
- `.message-content` - Message text
- `.message-author` - Author name
- `.message-timestamp` - Time display

### Modals
- `.modal` - Modal container
- `.modal-overlay` - Background overlay
- `.modal-content` - Modal body
