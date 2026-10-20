# Third-party notices

This file lists third-party code that ships with the Plexichat web client. Use it to check licenses before you distribute a build.

## Summary table

| License | Packages | Notes |
|---------|----------|-------|
| MIT | 258 | Permissive. Most JS libs. |
| Apache-2.0 | 39 | Includes Univer and Playwright |
| ISC | 19 | Permissive |
| BSD-3-Clause | 15 | Permissive |
| BSD-2-Clause | 6 | Permissive |
| BlueOak-1.0.0 | 5 | Permissive |
| MIT-0 | 3 | Permissive |
| Python-2.0 | 1 | Permissive |
| CC0-1.0 | 1 | Public domain |
| 0BSD | 1 | Permissive |

All listed licenses are permissive. The installed tree contains no GPL, AGPL, SSPL, MPL, EPL, or LGPL.

You can verify the counts with `npm run audit:licenses`. See `plexichat-client/package.json:20`.

## Univer (spreadsheet engine)

You use Univer to render PlexiSum workbooks.

### Packages (all `0.25.1`)

- `@univerjs/core`
- `@univerjs/preset-sheets-core`
- `@univerjs/design`, `@univerjs/ui`, `@univerjs/sheets`, `@univerjs/sheets-ui`
- `@univerjs/sheets-formula`, `@univerjs/sheets-formula-ui`
- `@univerjs/sheets-numfmt`, `@univerjs/sheets-numfmt-ui`
- `@univerjs/engine-formula`, `@univerjs/engine-render`, `@univerjs/engine-numfmt`
- `@univerjs/network`, `@univerjs/rpc`
- Plus dependencies: `@univerjs/docs-ui`, `@univerjs/sheets-conditional-formatting`, `@univerjs/sheets-data-validation`, `@univerjs/sheets-filter`

Source: `https://github.com/dream-num/univer`

License: Apache-2.0

Copyright: 2023-present DreamNum Co., Ltd.

You pin all Univer packages to `0.25.1`. See `plexichat-client/package.json:58`.

### Protocol and telemetry

- `@univerjs/protocol` has no `LICENSE` file in the tarball. It has `license: "Apache-2.0"` in `package.json` at `0.25.1`.
- `@univerjs/telemetry` (a dependency of `@univerjs/sheets-ui`) has no license field in `package.json`. It ships an Apache-2.0 `LICENSE` file in the tarball.
- Both packages live in the `dream-num/univer` monorepo. The repository root `LICENSE` is Apache-2.0. You treat both packages as Apache-2.0 for attribution.

You do not use `@univerjs/facade` at runtime. You import `FUniver` from `@univerjs/core/facade`.

### Commercial packages that are excluded

- `@univerjs-pro/*` is commercial. You do not install it.
- `@univerjs/presets` and `@univerjs/preset-sheets-collaboration` pull in `@univerjs-pro/*` as hard dependencies. You avoid these two packages.
- You audit the installed tree and find no copyleft and no commercial entries.

## Other bundled libraries

- **CodeMirror 6** (`@codemirror/*`, `@lezer/*`) — MIT — You use it for artifact and PlexiScript editors. Vite keeps it in separate chunks. See `plexichat-client/vite.config.js` (`build.rollupOptions.output.manualChunks`).
- **Phosphor Icons** (`phosphor-icons`) — MIT
- **Vite** — MIT — Build tool. See `plexichat-client/package.json:44`.
- **Playwright** — Apache-2.0 — Test tool. See `plexichat-client/package.json:35`.
- **sqlite-wasm** (`@sqlite.org/sqlite-wasm`) — MIT
- **fzstd** — MIT

Vite splits CodeMirror and Univer into `editor-*` and `univer` chunks. This keeps the main chat shell small and independently cacheable.

## No copyleft

The client contains no copyleft licenses. The client is static JavaScript. You do not link GPL code.

## How you integrate Univer

- You do not fork Univer.
- You keep Univer behind your workbook protocol.
- You use bounded-viewport REST reads and idempotent range operations.
- Univer is not the source of truth for persistence.
- You keep Apache-2.0 attribution if you change the adapter.

## Infrastructure that shapes legal scope

These versions are part of your SBOM context:

| Component | Version | Proof |
|-----------|---------|-------|
| Postgres | `18-alpine` | `docker-compose.yml` (`db` service) |
| Valkey | `9.1.1` | `docker-compose.yml` |
| Python | `3.14` | `Dockerfile` |

## Configuration and API notes that affect distribution

- The API base is `/api/v1`. See `plexichat-client/src/js/api/core.js`.
- The WebSocket gateway is at `/gateway`. It is not `/ws/`. See `plexichat-client/vite.config.js` (`server.proxy` and `preview.proxy`) and `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`).
- The readiness probe is at `GET /api/v1/ready`. See `plexichat/src/api/routes/health.py:18`.
- The detailed health check is at `GET /api/v1/health`.
- If you fork the server, use the correct config keys: `server.host`/`server.port`/`server.reload`, `api_prefix`, `tls`, and SFU `aiortc`. See `plexichat/src/config_defaults.py:70`, `plexichat/src/config_defaults.py:130`, `plexichat/src/config_defaults.py:396`, and `plexichat/src/config_defaults.py:618`.

Additional API shapes that affect client compliance:

- The channel field is `channel_type`, not `type`, and includes `read_receipts_enabled`. See `plexichat/src/api/schemas/servers.py:87`.
- Message `read_by` is a list of `ReaderInfo` objects with `id`, `username`, and `avatar_url`. See `plexichat/src/api/schemas/messages.py:94`.
- The server rejects wildcard `*` and `users.*` for role scopes. See `plexichat/src/api/routes/admin/roles.py:200`. Valid scopes are in `plexichat/src/core/admin/permissions.py:42`.

## How to check licenses

1. Run the audit:

   ```bash
   npm run audit:licenses
   ```

   This script reads each top-level and scoped package and checks its license field and `LICENSE` file.

2. If you add a dependency:

   1. Check that its license is permissive.
   2. Add it to this file.
   3. Reject GPL, AGPL, SSPL, MPL, EPL, LGPL, and commercial licenses unless you get written approval.

## Attribution

Keep this file with any build you ship in `dist/`. It serves as the notice file for bundled code.
