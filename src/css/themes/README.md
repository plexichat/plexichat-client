# Themes

Use this directory to change layout and color theming without modifying markup. All theming is driven by CSS variables.

## Architecture

The theme system has three layers:

1.  **Base CSS** — Reset, typography, and variable defaults.
2.  **Color theme** — Overrides for `--bg-*` and `--text-*` variables.
3.  **Layout mode** — Overrides for spacing and panel layout.

The current build uses a single layout mode: `next`.

## Load order

Load CSS in the following order so that later files override earlier ones:

1.  `base.css`
2.  `themes/next.css`
3.  Custom user CSS (if enabled)

Keep this order so layout can override color.

## Available theme file

| File | Description |
|------|-------------|
| `themes/next.css` | Sole layout mode. Provides a glassmorphic design with OKLCH color blending. |

There is no `classic.css` in this build. Add a new theme file only when required.

## Color variables

Set these core variables in your theme:

| Variable | Use |
|----------|-----|
| `--bg-primary` | Main page background. |
| `--bg-secondary` | Sidebars and panels. |
| `--bg-tertiary` | Inputs and modals. |
| `--bg-floating` | Tooltips and dropdowns. |
| `--text-primary` | Main text. |
| `--text-secondary` | Labels and metadata. |
| `--text-muted` | Timestamps and placeholders. |
| `--text-link` | Links. |
| `--accent` | Primary accent. |
| `--accent-hover` | Accent on hover. |
| `--accent-active` | Accent when active. |
| `--border` | Default border. |
| `--border-light` | Light border. |
| `--border-focus` | Border on focus. |
| `--success` | Success state. |
| `--warning` | Warning state. |
| `--error` | Error state. |
| `--info` | Info state. |
| `--status-online` | Online (green). |
| `--status-idle` | Idle (yellow). |
| `--status-dnd` | Do not disturb (red). |
| `--status-offline` | Offline (gray). |

## Spacing variables

`next.css` defines these layout variables:

```css
--next-topbar-height: 56px;
--next-sidebar-width: 260px;
--next-members-width: 240px;
--message-padding-left: 20px;
--message-padding-right: 20px;
```

Use the shared spacing tokens for consistent padding and margins:

| Token | Value |
|-------|-------|
| `--space-xs` | 4 px |
| `--space-sm` | 8 px |
| `--space-md` | 16 px |
| `--space-lg` | 24 px |
| `--space-xl` | 32 px |

## Typography variables

```css
--font-size-xs: 12px;
--font-size-sm: 14px;
--font-size-md: 16px;
--font-size-lg: 18px;
--font-size-xl: 20px;
--font-weight-normal: 400;
--font-weight-medium: 500;
--font-weight-bold: 700;
```

## Radius variables

```css
--radius-sm: 4px;
--radius-md: 8px;
--radius-lg: 12px;
--radius-xl: 16px;
--radius-full: 9999px;
```

## Create a color theme

### 1. Create the file

Create `src/css/themes/mytheme.css`:

```css
[data-theme="mytheme"] {
  --bg-primary: #1a1a2e;
  --bg-secondary: #16213e;
  --bg-tertiary: #0f3460;
  --text-primary: #eaeaea;
  --accent: #e94560;
  --border: #2a2a4e;
}
```

### 2. Register the theme

Add the theme to the settings selector by updating the theme list in `src/js/settings.js`.

### 3. Apply the theme

```js
document.documentElement.setAttribute('data-theme', 'mytheme');
```

### 4. Test the theme

Verify rendering across:

*   Messages and mentions
*   Buttons and inputs
*   Modals and tooltips
*   Server and channel lists
*   Member list and presence indicators

## Layout mode: Next

Next is the only layout mode in this build. It provides:

*   A horizontal server bar at the top (`var(--next-topbar-height)`).
*   A vertical channel sidebar on the left (`var(--next-sidebar-width)`).
*   Main content in the center and a members sidebar on the right (`var(--next-members-width)`).
*   Increased spacing and rounded cards.
*   Glassmorphism with `backdrop-filter` and `color-mix(in oklch)`.

Customize Next by overriding its variables:

```css
body.theme-next {
  --next-topbar-height: 56px;
  --next-sidebar-width: 260px;
}
```

See `next.css:7` for the full set of variable defaults.

## Accent colors

Use accent tokens to let users choose an accent. Set the accent with JavaScript:

```js
document.documentElement.style.setProperty('--accent', color);
localStorage.setItem('plexichat-accent', color);
```

Ensure the accent remains visible on both dark and light backgrounds and meets contrast requirements.

## Best practices

*   Use CSS variables instead of hard-coded colors.
*   Meet WCAG contrast ratios (4.5:1 for normal text, 3:1 for large text).
*   Use `var(--space-*)` for padding and margins.
*   Avoid pure black or pure white; use dark or light grays.
*   Use semantic color variables for success, warning, and error states.

## Test your changes

Test in Chrome, Edge, Firefox, and Safari, plus iOS Safari and Chrome on Android. Check:

*   Color contrast
*   Keyboard navigation
*   Focus rings
*   Screen reader labels

## Reference themes

```css
/* Dark */
--bg-primary: #36393f;
--bg-secondary: #2f3136;
--text-primary: #dcddde;
--accent: #5865f2;

/* Light */
--bg-primary: #ffffff;
--bg-secondary: #f2f3f5;
--text-primary: #060607;
```
