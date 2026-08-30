# Shared PlexiSuite client contracts

Suite apps share navigation and route context, not implementation details. Each app must remain usable when no PlexiChat channel is active.

## Overview

This directory holds the contracts that every PlexiSuite surface reuses: route parsing, app switching, loading lifecycle, and search helpers. The backend remains the authority for permissions; routes and UI state are convenience only.

Related code:

- `navigation.js` — hash parsing, building, and validation
- `navigation.types.js` — `SuiteRouteContext` and `SuiteNavigationRequest` typedefs
- `search.js` — `filterByText` and `createDebounceGate`
- `client-wal.js` — IndexedDB write-ahead log used by PlexiSum
- `sum-realtime.js` — realtime fabric for PlexiSum
- `artifact-workspace.js` and `workspace-header.js` — shared workspace chrome

## Route context

Routes encode enough context to survive refresh and browser history. The parser in `navigation.js:32` (`parseSuiteHash`) validates every value and rejects unknown app IDs, malformed IDs, and unsafe return paths.

Supported hash parameters:

| Parameter | Description |
| --- | --- |
| `app` | App ID. `suite` is an alias for `app`. |
| `artifact`, `item`, or `workbook` | Current domain object ID. The parameter name depends on the app (`navigation.js:26`). |
| `server` | Optional server scope. |
| `channel` or `conversation` | Optional return context. Conversations (`dm`, `group_dm`, `notes`) map to `conversation`. |
| `mode` | `workspace` (default) or `embedded`. Other values fall back to `workspace`. |
| `return` | Validated same-origin return path. Cross-origin or protocol-relative URLs are rejected. |

IDs must match `SAFE_ID_PATTERN` (`^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$`) in `navigation.js:3`. Return paths must start with `/`, must not start with `//`, and must share the current origin (`navigation.js:12`).

Examples:

```text
/app.html#app=plexiscribe
/app.html#app=plexiscribe&artifact=123
/app.html#app=plexisum&workbook=456
/app.html#app=plexistash&item=789
/app.html#app=plexichat&server=42&channel=99
/app.html#suite=home
```

Build routes with `suiteHash` and `suiteHomeHash` in `navigation.js:71`. Do not construct hash strings manually.

## App switcher behavior

The PlexiChat brand control exposes two related actions:

- **Click the brand** — Open the universal PlexiSuite home (`suiteHomeHash`).
- **Click the chevron or secondary control** — Open the compact app switcher.

When you switch apps, the current safe context (server, channel, or conversation from `currentChatContext` in `navigation.js:84`) is stored. Returning to PlexiChat restores the previous server and channel when they still exist and you still have access. If that context was deleted or revoked, the navigation falls back gracefully to the PlexiChat home. An unknown app ID never silently falls back to chat; it lands on the Suite home (`navigation.js:51`).

## Embedded versus workspace

- **Workspace** — A full app home or editor with app-specific navigation. This is the default (`mode=workspace`).
- **Embedded** — An editor opened from a message or artifact card. It provides a clear back-to-chat action and does not assume that it owns the entire page.

Both modes use the same artifact ID and the same permission checks. Existing global entry points such as `window.openPlexiscribe` remain as adapters until all callers use the registry.

## Loading lifecycle

Workspace and embedded surfaces must use the existing PlexiChat loading helpers from `../../ui/loading.js` (prefer the re-exports in `../../ui/index.js`):

- `renderLoadingBlock(message, options)` — Route or workspace surface.
- `renderSpinner(size, variant)` — Compact control or toolbar action.
- `renderInlineLoading(message, variant)` — Section or status text.
- `renderMenuLoading(message)` — App-switcher and menu loading.
- `showElementLoading(container, message)` and `hideElementLoading(container)` — Host containers that need an overlay.
- Existing skeleton helpers — Layouts whose final geometry is known.

Follow these rules:

- Use a full loading block for a page-level transition, an inline spinner for a local action, and a skeleton only where the final layout is known.
- Do not inject a second global overlay in embedded editors that would obscure the surrounding chat.
- Set `aria-busy="true"` on the active fetching container and expose status text through `role="status"` or `aria-live="polite"`. The shared helpers do not add these attributes for you.
- Clear the loading state on both success and failure, including aborted requests and reconnect exhaustion.
- Keep loading text escaped and respect reduced-motion styles.
- Loading indicators communicate progress only; they do not grant permission or imply that a mutation was persisted.

## Search helpers

Use the single implementation in `search.js` for all suite and chat search surfaces:

- `filterByText(items, query, fields)` — Case-insensitive substring filter over the specified fields or a haystack function (`search.js:21`).
- `createDebounceGate()` — A cancellable debounce gate. Await `gate.wait(ms)` before firing a server search; any newer input cancels the pending wait (`search.js:37`).

Create one gate per search surface. The launcher, the PlexiStash share picker (`../apps/plexistash/workspace.js:476`), and the PlexiSum workspace share the same gate implementation.

## Security rules

The backend is authoritative for every read, write, share, download, and operation. The client may hide unavailable actions for usability, but it must never enforce access.

- Never put permission decisions or storage paths in the route.
- Never trust a client-supplied capability state.
- Validate IDs and return paths as described in [Route context](#route-context).
- Treat navigation state as ephemeral convenience. Always re-validate on the server before acting.
