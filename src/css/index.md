# CSS architecture

Build all styles with Vite and import them through `src/css/entry-main.css`. `src/css/main.css` is a legacy entry that you keep for compatibility.

## Directory structure

```
css/
├── entry-main.css        # You import everything here (active entry)
├── main.css              # Legacy entry (compat only)
├── phosphor.css          # You load icons here
├── join.css              # You style join and federation UI here
├── base/                 # You set foundation here
├── components/           # You build reusable UI here
├── layout/               # You set page structure here
├── features/             # You style features here
├── themes/               # You set layout mode here
├── utilities/            # You add helpers here
└── suite/                # You style suite apps here
```

You confirm the list in `src/css/`.

## Where you find files

| Folder | Files | Import in `src/css/entry-main.css` |
|--------|-------|------------------------------------|
| `base/` | `reset.css`, `variables.css`, `typography.css` | Lines 5–7 |
| `components/` | `avatars.css`, `badges.css`, `buttons.css`, `cards.css`, `context-menu.css`, `emoji-picker.css`, `inputs.css`, `mentions.css`, `modals.css`, `tooltips.css`, `toast.css` | Lines 8–18 |
| `layout/` | `grid.css`, `sidebar.css`, `header.css`, `main-content.css`, `user-panel.css`, `suite-shell.css` | Lines 19–23 and line 47 |
| `features/` | `artifact-editor.css`, `artifacts.css`, `bookmarks.css`, `channels.css`, `friends.css`, `members.css`, `messages.css`, `plexiscribe.css`, `plexiscript.css`, `profile.css`, `servers.css`, `settings.css`, `voice.css`, `whiteboard.css` | Lines 24–37 |
| `features/` extra | `suite-workspace-fixes.css` (exists but not imported in `entry-main.css`) | — |
| `themes/` | `next.css` | Line 38 |
| `utilities/` | `animations.css`, `effects.css`, `helpers.css`, `responsive.css` | Lines 39–42 |
| `suite/` | `launcher.css`, `plexisum.css`, `plexisum-univer.css`, `plexistash.css` | Lines 43–46 |
| Root | `phosphor.css`, `join.css` | Lines 2 and standalone |

## Themes

You use one layout mode: `theme-next`.

Apply it on `<body>`:

```html
<body class="theme-next">
```

You find it in `src/css/themes/next.css:7`.

You do not use `classic.css` — it does not exist in this build.

You support 8 color themes through `[data-theme]` on `<html>`. You define them in `src/css/base/variables.css:137`:

*   `dark`, `light`, `midnight`, `abyss`, `forest`, `ocean`, `sunset`, `nord`

```html
<html data-theme="ocean">
```

You can combine `theme-next` with any color theme.

## Build

You run `vite build` from `package.json:7`.

You hash files in `src/vite.config.js:10` with `hashFile()` and the `fullCacheBust` plugin. You cache `/assets/` as `immutable` in `nginx.conf.example:131`. You serve HTML as `no-store`.

You serve the client from `nginx:stable-alpine` in `Dockerfile:9`.

You target:

*   `postgres` `18`
*   `valkey` `9.1.1`
*   `python` `3.14`

## Proxy

You proxy these paths in `vite.config.js:237` (`server.proxy`) and `vite.config.js:259` (`preview.proxy`):

*   `/api` to the backend.
*   `/health` to the backend.
*   `/gateway` to the backend with `ws: true` (WebSocket at `gateway.py:261`).

You check health at `/api/v1/ready` in `health.py:18`. Both `server.proxy` and `preview.proxy` target `http://127.0.0.1:5411` by default, or `PLAYWRIGHT_BACKEND_URL` when set.

## Related docs

*   [Base readme](base/README.md) — foundation and variables.
*   [Components readme](components/README.md) — reusable UI.
*   [Layout readme](layout/README.md) — page structure.
*   [Features readme](features/README.md) — feature views.
*   [Utilities readme](utilities/README.md) — helpers and responsive.
*   [Themes readme](themes/README.md) — layout and color theme guide.
*   [Suite readme](suite/README.md) — suite apps.
