# Plexichat CSS architecture

You find styles in `src/css/`. You import them through `entry-main.css` and you build them with Vite.

## Directory structure

```
css/
+-- entry-main.css        # Main entry — imports all modules
+-- base/                 # Foundation
|   +-- reset.css         # Reset and normalization
|   +-- variables.css     # CSS custom properties
|   +-- typography.css    # Fonts and text
+-- components/           # Reusable UI
|   +-- buttons.css       # Buttons
|   +-- inputs.css        # Inputs
|   +-- modals.css        # Modals
|   +-- cards.css         # Cards
|   +-- avatars.css       # Avatars
|   +-- badges.css        # Badges
|   +-- tooltips.css      # Tooltips
|   +-- context-menu.css  # Context menus
|   +-- emoji-picker.css  # Emoji picker
|   +-- toast.css         # Toasts
+-- layout/               # Page structure
|   +-- grid.css          # Grid helpers and auth page layout
|   +-- sidebar.css       # Sidebars and settings navigation
|   +-- header.css        # Header
|   +-- main-content.css  # Main area
|   +-- user-panel.css    # User panel and voice
|   +-- suite-shell.css   # PlexiSuite standalone/overlay shell
+-- features/             # Feature styles
|   +-- messages.css      # Messages
|   +-- channels.css      # Channels
|   +-- servers.css       # Servers
|   +-- members.css       # Members
|   +-- friends.css       # Friends
|   +-- voice.css         # Voice and video
|   +-- settings.css      # Settings page
+-- suite/                # PlexiSuite app surfaces
|   +-- launcher.css      # Launcher, app/recent cards
|   +-- plexisum.css      # PlexiSum spreadsheet app
+-- themes/               # Layout modes
|   +-- next.css          # Next (sole layout mode)
+-- utilities/            # Helpers
    +-- animations.css    # Keyframes and loaders
    +-- helpers.css       # Utility classes
    +-- responsive.css    # Media queries and mobile layout
```

You confirm this list in the `css/` directory.## Theme system

You support one layout mode:

| Mode | Class | Style |
| --- | --- | --- |
| Next | `theme-next` | Spacious, flat surfaces, squircle geometry |

`themes/classic.css` was removed; `theme-next` is the sole layout mode. The
mode is applied as a class on `<body>`:

```html
<body class="theme-next">
```

You support color themes with `data-theme` on `<html>`:

- `dark`, `light`, `midnight`, `abyss`, `forest`, `ocean`, `sunset`, `nord`

Example:

```html
<html data-theme="ocean">
```

You can combine the layout mode with any color theme.

## CSS variables

You define variables in `base/variables.css` and you reuse them across modules.
All colors are OKLCH primitives; components consume the semantic aliases.

| Variable | Purpose |
| --- | --- |
| `--bg-primary` | Primary background |
| `--bg-secondary` | Secondary background |
| `--bg-tertiary` | Tertiary background |
| `--bg-hover` | Hover background |
| `--text-primary` | Primary text |
| `--text-secondary` | Secondary text |
| `--text-muted` | Muted text |
| `--accent` | Accent color |
| `--accent-hover` | Accent hover color |
| `--accent-rgb` | Accent as `r, g, b` triplet for `rgb(var(--accent-rgb), a)` |
| `--success`, `--warning`, `--error` | Status colors |
| `--space-xs` to `--space-2xl` | Spacing scale |
| `--radius`, `--radius-lg` | Corner radius |

### Squircle radii

Anything that reads as a rounded rectangle (cards, fields, buttons, pills,
menus) uses the `--sq*` presets together with `corner-shape`:

```css
.widget {
    border-radius: var(--sq);
    corner-shape: var(--corner-smoothing);
}
```

| Variable | Value |
| --- | --- |
| `--sq-sm` | 8px |
| `--sq` | 12px |
| `--sq-lg` | 16px |
| `--sq-xl` | 22px |
| `--sq-2xl` | 28px |
| `--corner-smoothing` | elliptical fallback; upgrades to `squircle` via `@supports (corner-shape: squircle)` |

### Motion system

Animations are snappy and springy. Entrances use `--ease-out`, playful pops
(reactions, toggles, hover actions) use `--ease-spring`, exits and moves use
`--ease-swift`. Durations: `--dur-fast` (120ms), `--dur` (180ms), `--dur-slow`
(280ms), `--dur-slower` (420ms).

`base/reset.css` collapses every transition and animation under
`prefers-reduced-motion: reduce`.

### Surfaces and elevation

| Variable | Purpose |
| --- | --- |
| `--surface-hover` | Interactive hover tint (white on dark themes, black on light) |
| `--surface-active` | Pressed/active tint |
| `--surface-selected` | Selected-item tint (accent-based) |
| `--shadow-xs`, `--shadow-menu`, `--shadow-pop` | Layered elevation for cards, menus, popovers |
| `--focus-ring` | Keyboard focus ring |

Interactive rows (messages, channel items, nav links) use the `--surface-*`
tints instead of opaque `--bg-hover` fills, so hover states stay subtle on any
theme. Message avatars and server icons are squircles; server icons morph to a
circle on hover.

You set accent variables at runtime with `public/js/theme-init.js`. You store the
accent in `localStorage.plexichat-accent`; the runtime value is pinned as an
inline style on `<html>` and takes precedence over theme blocks.

## Usage

You include the main CSS in HTML:

```html
<link rel="stylesheet" href="/css/entry-main.css">
```

You let Vite hash the output in `dist/assets/`. You cache `/assets/` as `immutable` in `nginx.conf.example:131` and you serve HTML as `no-store`.

## Build and deploy

You build with `vite build` (`package.json:8`). You hash filenames with `vite.config.js` (`hashFile`). You copy `public/favicon.svg` and `public/robots.txt` verbatim. You serve the client from `nginx:stable-alpine` (`Dockerfile:9`). You target backend `postgres 18`, `valkey 9.1.1`, and `python 3.14`.

## Development

You follow these steps when you add styles:

1. Choose the correct module folder (`base`, `components`, `layout`, `features`, `suite`, `themes`, or `utilities`).
2. Add styles to that module file.
3. Use CSS variables for color and spacing; use `--sq*` + `corner-shape` for rounded rectangles and `--ease-*`/`--dur-*` for motion.
4. Interactive rows use `--surface-hover`/`--surface-selected` tints, not opaque fills.
5. Test the `theme-next` layout with at least one dark and the light color theme.
6. Test responsive behavior on mobile.

You run lint with `npm run lint`. You check stylelint for `src/**/*.css` and you verify both themes in the browser.
