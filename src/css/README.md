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
|   +-- grid.css          # Grid helpers
|   +-- sidebar.css       # Sidebar
|   +-- header.css        # Header
|   +-- main-content.css  # Main area
|   +-- user-panel.css    # User panel and voice
+-- features/             # Feature styles
|   +-- messages.css      # Messages
|   +-- channels.css      # Channels
|   +-- servers.css       # Servers
|   +-- members.css       # Members
|   +-- friends.css       # Friends
|   +-- voice.css         # Voice and video
|   +-- settings.css      # Settings page
+-- themes/               # Layout modes
|   +-- classic.css       # Classic (compact)
|   +-- next.css          # Next (spacious)
+-- utilities/            # Helpers
    +-- animations.css    # Keyframes
    +-- helpers.css       # Utility classes
    +-- responsive.css    # Media queries
```

You confirm this list in the `css/` directory.

## Theme system

You support two layout modes:

| Mode | Class | Style |
| --- | --- | --- |
| Classic | `theme-classic` | Compact and gaming-focused |
| Next | `theme-next` | Spacious and professional |

You apply the mode as a class on `<body>`:

```html
<body class="theme-classic">
<body class="theme-next">
```

You support color themes with `data-theme` on `<html>`:

- `dark`, `light`, `midnight`, `forest`, `ocean`, `sunset`, `nord`

Example:

```html
<html data-theme="ocean">
```

You can combine any layout mode with any color theme.

## CSS variables

You define variables in `base/variables.css` and you reuse them across modules:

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
| `--success`, `--warning`, `--error` | Status colors |
| `--space-xs` to `--space-2xl` | Spacing scale |
| `--radius`, `--radius-lg` | Corner radius |

You set accent variables at runtime with `src/js/theme-init.js:106`. You store the accent in `localStorage.plexichat-accent`.

## Usage

You include the main CSS in HTML:

```html
<link rel="stylesheet" href="/css/entry-main.css">
```

You let Vite hash the output in `dist/assets/`. You cache `/assets/` as `immutable` in `nginx.conf.example:131` and you serve HTML as `no-store`.

## Build and deploy

You build with `vite build` (`package.json:7`). You hash filenames with `vite.config.js:10`. You copy `public/favicon.svg` and `public/robots.txt` verbatim. You serve the client from `nginx:stable-alpine` (`Dockerfile:9`). You target backend `postgres 18`, `valkey 9.1.1`, and `python 3.14`.

## Development

You follow these steps when you add styles:

1. Choose the correct module folder (`base`, `components`, `layout`, `features`, `themes`, or `utilities`).
2. Add styles to that module file.
3. Use CSS variables for color and spacing.
4. Test in both layout modes (`theme-classic` and `theme-next`).
5. Test responsive behavior on mobile.

You run lint with `npm run lint`. You check stylelint for `src/**/*.css` and you verify both themes in the browser.
