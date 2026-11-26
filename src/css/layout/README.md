# Layout CSS module

Use this module to set page structure. You import it after `components/` in `src/css/entry-main.css:19` (`grid.css`, `sidebar.css`, `header.css`, `main-content.css`, `user-panel.css`) and `suite-shell.css` at line 47.

## Files

| File | Purpose |
|------|---------|
| `grid.css` | Grid, flex, `app-container`, auth and settings shells, and flex utilities. |
| `sidebar.css` | Server and channel sidebars. |
| `header.css` | Top header and channel header actions. |
| `main-content.css` | Main content area and welcome screen. |
| `user-panel.css` | Bottom user panel and voice bar. |
| `suite-shell.css` | Suite shell and workspace frame (also imported at `src/css/entry-main.css:47`). |

You find all 6 files in `src/css/layout/`.

## Layout structure

```
+-----------------------------------------------------------------+
| [Header - content-header]                                       |
+----+----------+---------------------------------+---------------+
|    |          |                                 |               |
| S  | Channel  |      Main content area          |   Members     |
| e  | Sidebar  |      (main-content)             |   Sidebar     |
| r  |          |                                 |               |
| v  |          +---------------------------------+               |
| e  |          | [Message input]                 |               |
| r  |          +---------------------------------+---------------+
| [User panel - user-panel]                                       |
+-----------------------------------------------------------------+
```

You set the frame in `src/css/themes/next.css:19` (`body.theme-next .app-container` is `display: flex` with `height: 100dvh` and `padding-top: var(--next-topbar-height)`).

You use a fixed top bar for servers in `src/css/themes/next.css:29` (`body.theme-next .server-sidebar` is `position: fixed` with `height: var(--next-topbar-height)`).

## Dimensions

You define sizes in `src/css/base/variables.css:60` and `src/css/themes/next.css:7`:

*   `--server-sidebar-width: 72px`
*   `--channel-sidebar-width: 240px`
*   `--members-sidebar-width: 240px`
*   `--header-height: 48px`
*   `--user-panel-height: 52px`
*   `--next-topbar-height: 56px` in `src/css/themes/next.css:8`
*   `--next-sidebar-width: 260px` in `src/css/themes/next.css:9`
*   `--next-members-width: 240px` in `src/css/themes/next.css:10`
*   `--safe-area-top` and `--safe-area-bottom` with `env(safe-area-inset-*)` for notched devices

## Layout mode

You use `theme-next` only.

Add `theme-next` on `<body>`:

```html
<body class="theme-next">
```

You set `app-container` as a flex row in `src/css/themes/next.css:19`. You add `padding-top: var(--next-topbar-height)` for the fixed top bar. You do not use `theme-classic`.

## Responsive behavior

You handle tablet and mobile in `src/css/utilities/responsive.css`:

*   You hide `.mobile-nav`, `.mobile-menu-btn`, `.mobile-members-btn`, and `.mobile-overlay` on desktop.
*   You enable mobile layout with `body.mobile-layout` — sidebars become fixed overlays that you show with `transform: translateX(0)` and an `.open` class.
*   You add padding for `var(--mobile-nav-height)` and `var(--safe-area-bottom)` in the main content.
*   You handle notched devices with `--safe-area-top` and `--safe-area-bottom`.
*   You hide the members sidebar on small screens and collapse sidebars on mobile.
*   You keep the top bar fixed on mobile.

## Best practices

*   Use flex and grid utilities from `src/css/layout/grid.css` (`.flex`, `.flex-col`, `.gap-*`, `.items-center`).
*   Use variables for every width and height. Do not hard-code dimensions.
*   Test the layout in both `dark` and `light` themes and at `width >= 1600px` where sidebars expand to `280px`.
*   Test touch targets on mobile — `src/css/utilities/responsive.css` enforces `44px` minimum for coarse pointers.
