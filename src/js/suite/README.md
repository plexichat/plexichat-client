# PlexiSuite client scaffold

This directory is the client-side product boundary for the PlexiSuite expansion.
It is deliberately scaffolded on top of the existing Plexichat client rather
than replacing the current application shell.

## Product model

Plexichat remains the core platform and the default communication app. The
other applications are client-side product surfaces backed by Plexichat's
identity, permissions, artifact, media, REST, and WebSocket systems:

- PlexiScribe — rich documents, notes, and transcripts.
- PlexiScript — code and technical files.
- PlexiBoard — collaborative visual boards.
- PlexiStash — Google Drive-like files, links, folders, and shared collections.
- PlexiSum — collaborative, permission-aware high-performance workbooks.

"Standalone" means independently usable and navigable, not independently
deployed. Each app must have its own home screen, navigation, empty states,
search, templates, settings, onboarding, creation flow, and deep links.

## Directory map

- `registry/` — the declarative app catalog and manifest contracts.
- `home/` — the universal PlexiSuite launcher and its data contract.
- `shared/` — navigation/context contracts shared by all app surfaces.
- `apps/` — product-specific plans and contracts for each app home/workspace.
- `../api/` — the existing shared Plexichat API client remains the transport;
  app-specific clients must not bypass its auth/error conventions.
- `../../css/suite/` — suite-level visual tokens and layout guidance.

## Mounting rule

The first implementation should mount a suite surface inside the authenticated
`app.html` shell. It must not assume that a chat channel is active and must not
rewrite the existing chat DOM in order to render a suite home. A future route
may use a dedicated HTML entry point, but the same app registry and navigation
contracts must work in either host.

## Loading rule: reuse the core client system

PlexiSuite must reuse the existing Plexichat loading primitives wherever they
fit rather than creating app-specific spinner markup or animation CSS. The
shared implementation lives in `../ui/loading.js` and is re-exported by
`../ui/index.js`:

- `renderSpinner(size, variant)` for compact controls and toolbar actions
- `renderLoadingBlock(message, options)` for a route or workspace surface
- `renderInlineLoading(message, variant)` for section/status text
- `renderMenuLoading(message)` for app-switcher and menu loading
- `showElementLoading(container, message)` and `hideElementLoading(container)`
  for host containers that need an overlay
- the existing skeleton helpers for layouts whose final geometry is known

New suite code should import these helpers through the existing UI utility
boundary where possible. Legacy global helpers are compatibility fallbacks,
not a reason to duplicate the implementation. Keep loading text escaped,
mark the fetching region with `aria-busy="true"`, and expose status changes via
`role="status"` or a polite live region. Respect the existing reduced-motion
styles. A suite-specific loader is justified only when the shared primitive
cannot express a genuinely different state, and then it should be added to
the shared UI system rather than to an individual app.

## Compatibility rule

Keep the existing entry points during migration:

- `window.openPlexiscribe` / `window.createPlexiscribe`
- `window.openPlexiscript` / `window.createPlexiscript`
- `window.openWhiteboard` / `window.createWhiteboard`

They are compatibility adapters for embedded artifact flows. A full app
workspace should use the shared navigation context and the registry, while a
message attachment may still open an embedded editor.

## Current runtime boundary

The launcher is now mounted by the main client entrypoint and uses the
read-only `/suite/apps` and `/suite/home/recent` endpoints. It keeps the chat
DOM mounted while switching surfaces. Stash and Sum have live clients:

- **PlexiStash** — `apps/plexistash/workspace.js` renders an item workspace
  (metadata, tags, note editing, version history, grants, permission-checked
  download tickets) backed by the Stash REST API and `api/stash.js` wrappers.
- **PlexiSum** — `apps/plexisum/workspace.js` renders through the lazy-loaded
  Univer engine (the only renderer) and is wired to the realtime fabric via
  `shared/sum-realtime.js` (gateway opcodes 64-67) with a revision-poll
  fallback for deployments without a gateway. Edits are persisted through an
  IndexedDB client WAL (`shared/client-wal.js`) and replayed on mount and
  reconnect. Charts, pivot tables, and sparkline previews are surfaced from the
  current selection; workbooks can be saved as templates; and render quality
  is configurable from the PlexiSum settings section.

This slice does not alter artifact migrations or the existing embedded editor
entry points. Future app workspaces should extend the launcher rather than
bypassing the registry or creating a second loading system.
