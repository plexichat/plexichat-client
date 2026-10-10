# Utilities CSS

Helper styles and small, reusable utilities. Import this directory last so utilities can override component and theme styles.

## Overview

Import utilities through `main.css` in this order: base, layout, theme, then utilities. Keep each utility small and single-purpose. Add new utilities here instead of in component files.

## Files

| File | Description |
|------|-------------|
| `animations.css` | Keyframes, skeletons, and loader visuals. |
| `responsive.css` | Breakpoints, mobile layout, safe-area handling, and touch adjustments. |
| `helpers.css` | Visibility, spacing, text, cursor, and status helpers. |
| `effects.css` | Ambient background, glassmorphism, glow, and focus effects. |

## `animations.css`

### Keyframes

| Keyframe | Description |
|----------|-------------|
| `pulse` | Opacity pulse. |
| `highlightPulse` | Highlight flash from accent to transparent. |
| `shimmer` | Horizontal sweep for skeleton loaders. |
| `pcx-orbit`, `pcx-core-pulse` | Orbital loader system. |
| `pcx-morph-spin`, `pcx-morph-shape` | Morphing loader shape and rotation. |
| `pcx-dot-bounce` | Bouncing-dot loader. |
| `pcx-sweep-a`, `pcx-sweep-b` | Sweep trail rotation. |

Root loader tokens are defined in `animations.css:61`:

```css
--pcx-loader-teal: #00ffc6;
--pcx-loader-purple: #8b5cf6;
--pcx-loader-core: #e9d5ff;
```

### Utility classes

| Class | Description |
|-------|-------------|
| `.skeleton`, `.skeleton-text`, `.skeleton-avatar`, `.skeleton-media` | Shimmer placeholders. |
| `.skeleton-pill`, `.skeleton-line` | Pill and line variants. |
| `.pcx-spinner`, `.pcx-orbital`, `.pcx-morph`, `.pcx-dots`, `.pcx-sweep` | Loader visuals. Use `--sm`, `--md`, `--lg` modifiers to change size. |
| `.pcx-loading-bar`, `.pcx-loading-overlay`, `.inline-loading` | Loading containers and inline states. |

## `responsive.css`

### Mobile UI visibility

Hide mobile-only elements on desktop by default:

*   `.mobile-nav`, `.mobile-menu-btn`, `.mobile-members-btn`, `.mobile-overlay`

Enable mobile layout by adding the `mobile-layout` class to `body`. When active:

*   Sidebars become fixed overlays that slide in with `transform`.
*   A bottom navigation bar appears with `position: fixed`.
*   Content adds bottom padding for `var(--mobile-nav-height)` and `var(--safe-area-bottom)`.
*   Keyboard visibility removes bottom-nav padding and keeps the input above the keyboard.

### Breakpoints

| Breakpoint | Query |
|------------|-------|
| Mobile | `0–480 px` — `@media (max-width: 480px)` |
| Small tablet | `481–768 px` — `@media (max-width: 768px)` |
| Tablet | `769–1024 px` — `@media (max-width: 1024px)` |
| Desktop | `1025 px+` — `@media (min-width: 1025px)` |
| Large desktop | `1600 px+` — `@media (width >= 1600px)` |

### Touch adjustments

On coarse pointers (`hover: none` and `pointer: coarse`):

*   Interactive targets use a 44 px minimum.
*   Message hover actions are replaced by a tap-to-show pattern (`.show-actions`).

### Safe area and PWA

Handle notched devices with `var(--safe-area-top)` and `var(--safe-area-bottom)`. The styles support standalone PWA mode and dynamic viewport height (`100dvh`).

For PlexiSuite specifics such as notched-device padding and mobile sheet handling, see `css/suite/README.md`.

## `helpers.css`

| Class | Description |
|-------|-------------|
| `.hidden` | Hides the element (`display: none !important`). |
| `.invisible` | Hides visually but keeps layout (`visibility: hidden`). |
| `.mt-sm`, `.mt-md`, `.mt-lg` | Top margin. |
| `.mb-sm`, `.mb-md`, `.mb-lg` | Bottom margin. |
| `.p-sm`, `.p-md`, `.p-lg` | Padding. |
| `.text-truncate` | Single-line ellipsis. |
| `.text-wrap` | Breaks long words (`overflow-wrap: break-word`). |
| `.cursor-pointer`, `.cursor-default` | Cursor style. |
| `.select-all`, `.select-none` | Text selection behavior. |
| `.status-message`, `.success-message`, `.error-container` | Status and error UI containers. |

Additional helpers include password-requirement indicators (`.requirement`), checkbox groups (`.checkbox-group`), and error-page typography (`.error-code`, `.error-title`).

## `effects.css`

Used by the `next` layout mode to create the teal and violet aesthetic.

| Class | Description |
|-------|-------------|
| `.ambient-bg` | Fixed container for gradient orbs. Uses `::before` and `::after` with `drift-orb` animations. |
| `.ambient-grid` | Subtle grid overlay with radial mask. |
| `.ambient-arc`, `.ambient-arc-1`, `.ambient-arc-2` | Spinning arc decorations. |
| `.glass`, `.glass-sm`, `.glass-border` | Glassmorphism surfaces with `backdrop-filter: blur()`. |
| `.glow-teal`, `.glow-violet`, `.glow-text-teal` | Glow shadows for panels and text. |

`effects.css` also defines scrollbar styling and a global `:focus-visible` ring. To customize scrollbars or focus rings, edit this file instead of duplicating rules elsewhere.
