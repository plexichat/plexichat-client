# PlexiSuite CSS

Suite-level styles for the PlexiSuite launcher. Keep these styles separate from chat styles to prevent leakage between surfaces.

## Overview

The `suite` directory contains styles for shared shell components, app homes, and workspace layouts. All selectors are scoped to `.plexisuite-*`.

Import suite styles through `entry-main.css`.

## Files

| File | Description |
|------|-------------|
| `launcher.css` | Shell, header, grids, cards, dialogs, and skeleton loaders. Also contains workspace modes for Stash and Sum. |
| `plexistash.css` | Styles for the PlexiStash app home. |
| `plexisum.css` | Styles for the PlexiSum app home. |
| `plexisum-univer.css` | Styles for the Univer spreadsheet host used by PlexiSum. |

Styling for Sum workspace states is co-located with the relevant suite files.

## Selectors

Scope all selectors to `.plexisuite-*`.

Do not leak suite styles into chat components. Share typography, spacing, focus, and toast tokens with chat instead of duplicating them.

## Supported primitives

Build the following with this module:

*   App shell and app-switcher surfaces.
*   Home cards and section grids.
*   App headers, breadcrumbs, and recent-item cards.
*   Toolbar, search, and filter bars.
*   Workspace layouts for artifact-backed apps.
*   Empty states and inline error states.
*   Status badges and inline notices.

## Loading indicator

Reuse the core loader. Don't create a new spinner or keyframe if a core one already exists.

1.  Use markup from `src/js/ui/loading.js`.
2.  Use skeleton styles from `css/utilities/animations.css`.
3.  Position or size the loader inside the suite surface as needed.
4.  Don't change loader semantics or accessibility attributes.

## Visual identity

Use CSS variables and accent tokens instead of inline colors. Use `color-mix()` for soft accent backgrounds.

Available accent tokens:

*   `scribe`
*   `script`
*   `board`
*   `stash`
*   `sum`

Example:

```css
.suite-app-stash .plexisuite-app-icon {
  color: #34d399;
  background: rgb(52 211 153 / 0.14);
}
```

All spacing and color values use CSS variables such as `var(--space-md)`, `var(--accent)`, and `var(--bg-secondary)`.

## Responsive design and motion

*   Support desktop, tablet, and mobile breakpoints.
*   Add bottom padding for the mobile navigation bar when the shell is not in workspace mode. See the `.plexisuite-shell:not(.plexisuite-workspace-mode)` rule in `launcher.css`.
*   Respect `prefers-reduced-motion` by removing transitions for app cards, feed cards, and arrows.

PlexiSum workspace mode uses a fixed viewport-height flex column (`plexisuite-workspace-mode`) so the spreadsheet host has a definite height. On narrow screens, the content column scrolls vertically to avoid clipping the stacked toolbar.

## Skeleton loaders

Use shimmer skeletons while fetching apps or recent items to improve perceived performance.

| Class | Use |
|-------|-----|
| `.plexisuite-skeleton` | Base shimmer container. |
| `.plexisuite-skeleton-card` | Card placeholder (80 px height). |
| `.plexisuite-skeleton-text` | Text-line placeholder. |
| `.plexisuite-skeleton-icon` | Icon placeholder (42 px). |

Skeletons use the `plexisuite-skeleton-shimmer` keyframe defined in `launcher.css`. For generic skeletons, use the utilities in `css/utilities/animations.css` instead.

## App-specific notes

### PlexiStash

Supports grid and list view modes via `is-list`. Includes view-toggle controls, thumbnail previews for media and file types, and template or artifact grids.

### PlexiSum

Embeds the Univer spreadsheet. The shell switches to workspace mode when `setWorkspaceMode(appId === 'plexisum')` is active: the launcher chrome (hero, toolbar, app grid) is hidden and the workspace owns the surface.
