# Base CSS module

Use this module to set the core style foundation for the client. You import it first in `src/css/entry-main.css`.

## Prerequisites

You need `src/css/entry-main.css` as the active entry point. `src/css/main.css` remains only for legacy compatibility.

## Files

| File | Purpose |
|------|---------|
| `reset.css` | Reset browser defaults. Set `box-sizing: border-box` and keep accessible `:focus-visible` styles. |
| `variables.css` | Define design tokens. Use OKLCH colors and semantic aliases. |
| `typography.css` | Define fonts and text styles. Set link, heading, code, and selection styles. |

You find all 3 files in `src/css/base/`.

## What `variables.css` defines

You define tokens in `src/css/base/variables.css:6` inside `:root`:

*   Spacing: `--space-xs` through `--space-2xl` (`4px` to `48px`).
*   Radius: `--radius-sm`, `--radius`, `--radius-lg`, `--radius-xl`, `--radius-full`.
*   Shadow: `--shadow-sm`, `--shadow-md`, `--shadow-lg`, `--shadow-elevated`, `--shadow-base`.
*   Font: `--font-sans`, `--font-mono`, `--text-xs` through `--text-2xl`, `--font-size-base` (`14px`).
*   Z-index: `--z-dropdown` (`100`) through `--z-toast` (`1300`).
*   Motion: `--transition` (`0.2s ease`), `--transition-fast`, `--transition-slow`.
*   Layout: `--server-sidebar-width` (`72px`), `--channel-sidebar-width` (`240px`), `--header-height` (`48px`), `--members-sidebar-width`, `--user-panel-height`.
*   Color: `--bg-primary`, `--bg-secondary`, `--bg-tertiary`, `--text-primary`, `--accent`, `--border`, `--ring`.

You define semantic aliases such as `--color-primary`, `--color-surface`, `--color-border`, and `--focus-ring` at `src/css/base/variables.css:114`. Use these aliases in components instead of raw primitives.

## Color themes

You override colors with `[data-theme]` in `src/css/base/variables.css:137`.

You support 8 themes:

*   `dark` — default dark theme.
*   `light` — light theme.
*   `midnight` — deep ink theme.
*   `abyss` — deep teal and violet theme.
*   `forest` — green-tinted theme.
*   `ocean` — blue-tinted theme.
*   `sunset` — warm red theme.
*   `nord` — cool gray-blue theme.

Apply a theme on `<html>`:

```html
<html data-theme="ocean">
```

You set the accent at runtime in `src/js/theme-init.js:106` with `document.documentElement.style.setProperty('--accent', color)`. You store the accent in `localStorage` under `plexichat-accent`.

## Load order

You load styles in `src/css/entry-main.css` in this order:

1.  `phosphor.css` and `base/` (`reset.css`, `variables.css`, `typography.css` at lines 5–7).
2.  `components/` at lines 8–18.
3.  `layout/` at lines 19–23 and `features/` at lines 24–37.
4.  `themes/next.css` at line 38.
5.  `utilities/` at lines 39–42 and `suite/` at lines 43–46, then `layout/suite-shell.css` at line 47.

You load `themes/next.css` after `base/` and `layout/` so that layout tokens can override base tokens. Use `entry-main.css` for new work; `main.css` is the legacy entry.

## Best practices

*   Use variables for every color and spacing value. Do not hard-code colors.
*   Test in both `dark` and `light` themes, plus at least one saturated theme such as `ocean` or `abyss`.
*   Respect `prefers-reduced-motion`. `src/css/base/reset.css:67` disables animations for users who prefer reduced motion.
