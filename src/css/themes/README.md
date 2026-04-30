# Theme Development Guide

This guide covers creating custom themes for Plexichat, including color themes, layout modes, and accent colors.

## Theme Architecture

Plexichat's theming system uses CSS custom properties (variables) for dynamic theming. The architecture consists of three layers:

1. **Base CSS**: Core styles, reset, typography, and CSS variable definitions
2. **Color Themes**: Color variable overrides for different color schemes
3. **Layout Modes**: Layout-specific overrides for Classic and Next modes

### Load Order

CSS files are loaded in this order:
1. `base.css` - Base styles and variable definitions
2. `themes/[color].css` - Color theme variables
3. `themes/classic.css` or `themes/next.css` - Layout mode overrides
4. Custom user CSS (if enabled)

This load order ensures proper precedence: layout modes can override color themes, and user CSS can override everything.

## CSS Variables

### Color Variables

Color themes define these core variables:

```css
/* Background Colors */
--bg-primary: Main background color
--bg-secondary: Secondary background (sidebars, panels)
--bg-tertiary: Tertiary background (inputs, modals)
--bg-floating: Floating elements (tooltips, dropdowns)

/* Text Colors */
--text-primary: Primary text color
--text-secondary: Secondary text (labels, metadata)
--text-muted: Muted text (timestamps, placeholders)
--text-link: Link text color

/* Accent Colors */
--accent: Primary accent color
--accent-hover: Accent color on hover
--accent-active: Accent color when active

/* Border Colors */
--border: Border color
--border-light: Light border color
--border-focus: Border color on focus

/* Status Colors */
--status-online: Online status green
--status-idle: Idle status yellow
--status-dnd: Do not disturb red
--status-offline: Offline gray

/* Functional Colors */
--success: Success messages
--warning: Warning messages
--error: Error messages
--info: Information messages
```

### Spacing Variables

Layout modes define spacing variables:

```css
/* Sidebar Widths */
--server-sidebar-width: Server list width
--channel-sidebar-width: Channel list width
--members-sidebar-width: Member list width

/* Spacing */
--space-xs: 4px
--space-sm: 8px
--space-md: 16px
--space-lg: 24px
--space-xl: 32px

/* Message Spacing */
--message-padding-left: Message left padding
--message-padding-right: Message right padding
--message-gap: Gap between messages
```

### Typography Variables

```css
/* Font Sizes */
--font-size-xs: 12px
--font-size-sm: 14px
--font-size-md: 16px
--font-size-lg: 18px
--font-size-xl: 20px

/* Font Weights */
--font-weight-normal: 400
--font-weight-medium: 500
--font-weight-bold: 700

/* Line Heights */
--line-height-tight: 1.25
--line-height-normal: 1.5
--line-height-relaxed: 1.75
```

### Border Radius Variables

```css
--radius-sm: 4px
--radius-md: 8px
--radius-lg: 12px
--radius-xl: 16px
--radius-full: 9999px
```

## Creating a Custom Color Theme

### Step 1: Create Theme File

Create a new CSS file in `src/css/themes/`:

```css
/* src/css/themes/mytheme.css */

[data-theme="mytheme"] {
  /* Background Colors */
  --bg-primary: #1a1a2e;
  --bg-secondary: #16213e;
  --bg-tertiary: #0f3460;
  --bg-floating: #1a1a2e;

  /* Text Colors */
  --text-primary: #eaeaea;
  --text-secondary: #a0a0a0;
  --text-muted: #666666;
  --text-link: #e94560;

  /* Accent Colors */
  --accent: #e94560;
  --accent-hover: #ff6b81;
  --accent-active: #c73e54;

  /* Border Colors */
  --border: #2a2a4e;
  --border-light: #3a3a6e;
  --border-focus: #e94560;

  /* Status Colors */
  --status-online: #4ade80;
  --status-idle: #fbbf24;
  --status-dnd: #f87171;
  --status-offline: #9ca3af;

  /* Functional Colors */
  --success: #4ade80;
  --warning: #fbbf24;
  --error: #f87171;
  --info: #60a5fa;
}
```

### Step 2: Register Theme

Add your theme to the theme selector in the settings UI:

```javascript
// In settings.js
const colorThemes = [
  { name: 'dark', label: 'Dark' },
  { name: 'light', label: 'Light' },
  { name: 'mytheme', label: 'My Theme' },
  // ...
];
```

### Step 3: Test Theme

Apply the theme:

```javascript
document.documentElement.setAttribute('data-theme', 'mytheme');
```

### Step 4: Refine Colors

Test your theme across all UI components:
- Messages and mentions
- Buttons and inputs
- Modals and tooltips
- Server and channel lists
- Member list
- Status indicators

## Layout Modes

Plexichat supports two layout modes with different design philosophies.

### Classic Mode

**Characteristics:**
- Compact, information-dense layout
- Vertical server sidebar
- Icon-heavy navigation
- Smaller UI elements
- Gaming-oriented aesthetic

**Layout Structure:**
```
+--------+----------+-----------+-------+
| Server | Channel  | Messages  | Members|
| Sidebar| Sidebar  |           | Sidebar|
+--------+----------+-----------+-------+
```

**Key Variables:**
```css
--server-sidebar-width: 72px;
--channel-sidebar-width: 240px;
--members-sidebar-width: 240px;
--message-padding-left: 12px;
--message-padding-right: 12px;
```

**Customizing Classic Mode:**

Create or modify `classic.css`:

```css
body.theme-classic {
  /* Adjust sidebar widths */
  --server-sidebar-width: 80px;
  --channel-sidebar-width: 260px;
  --members-sidebar-width: 220px;

  /* Adjust message spacing */
  --message-padding-left: 16px;
  --message-padding-right: 16px;
  --message-gap: 4px;

  /* Compact server icons */
  .server-item {
    width: 48px;
    height: 48px;
  }

  /* Dense message layout */
  .message {
    padding: 8px 12px;
    margin: 2px 8px;
  }
}
```

### Next Mode

**Characteristics:**
- Clean, minimal design
- Horizontal server bar
- Text labels on navigation
- Larger UI elements
- Professional aesthetic

**Layout Structure:**
```
+--------------------------+
| Server Bar (Horizontal)  |
+----------+---------------+
| Channel  | Messages      |
| Sidebar  |               |
+----------+---------------+
```

**Key Variables:**
```css
--next-topbar-height: 56px;
--next-sidebar-width: 260px;
--next-members-width: 240px;
--message-padding-left: 20px;
--message-padding-right: 20px;
```

**Customizing Next Mode:**

Create or modify `next.css`:

```css
body.theme-next {
  /* Adjust topbar height */
  --next-topbar-height: 64px;

  /* Adjust sidebar widths */
  --next-sidebar-width: 280px;
  --next-members-width: 260px;

  /* Adjust message spacing */
  --message-padding-left: 24px;
  --message-padding-right: 24px;

  /* Larger server icons */
  .server-item {
    width: 48px;
    height: 48px;
    border-radius: 12px;
  }

  /* Card-based messages */
  .message {
    padding: 16px 20px;
    margin: 8px 16px;
    border-radius: 8px;
    background: var(--bg-secondary);
  }
}
```

## Accent Color System

Accent colors provide user-customizable highlight colors that work with any theme.

### Default Accent Colors

```css
--accent-blue: #5865f2;
--accent-green: #3ba55c;
--accent-orange: #faa61a;
--accent-red: #ed4245;
--accent-purple: #9b59b6;
--accent-pink: #eb459e;
```

### Applying Custom Accent Colors

Users can set a custom accent color via settings:

```javascript
function setAccentColor(color) {
  document.documentElement.style.setProperty('--accent', color);
  document.documentElement.style.setProperty('--accent-hover', lighten(color, 10));
  document.documentElement.style.setProperty('--accent-active', darken(color, 10));
  localStorage.setItem('plexichat-accent', color);
}
```

### Accent Color Generation

Generate accent colors from hex input:

```javascript
function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

function lightenColor(hex, percent) {
  const rgb = hexToRgb(hex);
  const amount = Math.round(2.55 * percent);
  const r = Math.min(255, rgb.r + amount);
  const g = Math.min(255, rgb.g + amount);
  const b = Math.min(255, rgb.b + amount);
  return `rgb(${r}, ${g}, ${b})`;
}

function darkenColor(hex, percent) {
  const rgb = hexToRgb(hex);
  const amount = Math.round(2.55 * percent);
  const r = Math.max(0, rgb.r - amount);
  const g = Math.max(0, rgb.g - amount);
  const b = Math.max(0, rgb.b - amount);
  return `rgb(${r}, ${g}, ${b})`;
}
```

## Creating a Custom Layout Mode

For advanced customization, you can create a completely custom layout mode.

### Step 1: Create Layout File

Create `src/css/themes/custom.css`:

```css
body.theme-custom {
  /* Define layout variables */
  --custom-sidebar-width: 200px;
  --custom-header-height: 60px;
  --custom-spacing: 12px;

  /* Custom layout structure */
  .app-container {
    display: grid;
    grid-template-columns: var(--custom-sidebar-width) 1fr;
    grid-template-rows: var(--custom-header-height) 1fr;
    height: 100vh;
  }

  /* Custom component styles */
  .message {
    padding: var(--custom-spacing);
    border-bottom: 1px solid var(--border);
  }
}
```

### Step 2: Register Layout Mode

Add to layout mode selector:

```javascript
const layoutModes = [
  { name: 'classic', label: 'Classic' },
  { name: 'next', label: 'Next' },
  { name: 'custom', label: 'Custom' },
];
```

### Step 3: Apply Layout Mode

```javascript
function setLayoutMode(mode) {
  document.body.classList.remove('theme-classic', 'theme-next', 'theme-custom');
  document.body.classList.add(`theme-${mode}`);
  localStorage.setItem('plexichat-layout', mode);
}
```

## Theme Best Practices

### Color Contrast

Ensure sufficient contrast for accessibility:

- Text on background: Minimum 4.5:1 contrast ratio
- Large text: Minimum 3:1 contrast ratio
- Interactive elements: Minimum 3:1 contrast ratio

Use contrast checkers like WebAIM Contrast Checker.

### Consistent Spacing

Use spacing variables consistently:

```css
/* Good */
.button {
  padding: var(--space-sm) var(--space-md);
  margin: var(--space-md);
}

/* Bad - hardcoded values */
.button {
  padding: 8px 16px;
  margin: 16px;
}
```

### Semantic Color Usage

Use semantic color variables for functional colors:

```css
/* Good */
.error-message {
  color: var(--error);
  background: var(--bg-tertiary);
}

/* Bad - hardcoded colors */
.error-message {
  color: #f87171;
  background: #0f3460;
}
```

### Dark Mode Considerations

For dark themes:
- Use slightly lighter text colors for readability
- Avoid pure black (#000000) - use dark grays instead
- Use subtle borders to define structure
- Ensure accent colors stand out against dark backgrounds

### Light Mode Considerations

For light themes:
- Use slightly darker text colors for readability
- Avoid pure white (#ffffff) - use light grays instead
- Use stronger borders for definition
- Ensure accent colors are visible against light backgrounds

## Testing Themes

### Cross-Browser Testing

Test your theme in:
- Chrome/Edge (Chromium)
- Firefox
- Safari
- Mobile browsers (iOS Safari, Chrome Mobile)

### Component Testing

Test theme against all UI components:
- Messages and mentions
- Channels and servers
- Modals and tooltips
- Forms and inputs
- Buttons and links
- Status indicators
- Voice/video UI

### Accessibility Testing

Use accessibility tools to verify:
- Color contrast ratios
- Keyboard navigation
- Screen reader compatibility
- Focus indicators

## Theme Distribution

### Sharing Themes

Share your theme by providing:
- Theme CSS file
- Preview screenshots
- Installation instructions
- Compatibility notes

### Theme Repository

Consider creating a theme repository for community themes:
- GitHub repository with theme files
- Preview images
- Installation guide
- Theme documentation

## Existing Themes Reference

### Dark Theme (Default)

```css
--bg-primary: #36393f;
--bg-secondary: #2f3136;
--bg-tertiary: #202225;
--text-primary: #dcddde;
--text-secondary: #96989d;
--accent: #5865f2;
```

### Light Theme

```css
--bg-primary: #ffffff;
--bg-secondary: #f2f3f5;
--bg-tertiary: #e3e5e8;
--text-primary: #060607;
--text-secondary: #4e5058;
--accent: #5865f2;
```

### Ocean Theme

```css
--bg-primary: #1a2634;
--bg-secondary: #243447;
--bg-tertiary: #0f1a24;
--text-primary: #e8e8e8;
--text-secondary: #a0aec0;
--accent: #3182ce;
```

### Forest Theme

```css
--bg-primary: #1a2e1a;
--bg-secondary: #243e24;
--bg-tertiary: #0f1f0f;
--text-primary: #e8e8e8;
--text-secondary: #a0c0a0;
--accent: #38a169;
```

## Resources

- [CSS Custom Properties (MDN)](https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties)
- [WebAIM Contrast Checker](https://webaim.org/resources/contrastchecker/)
- [Color Contrast Analyzer (CCA)](https://www.paciellogroup.com/resources/contrast-analyser.html)
