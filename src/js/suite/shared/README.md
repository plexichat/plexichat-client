# Shared PlexiSuite client contracts

Suite apps share navigation and context, not implementation details. They must
remain usable when no Plexichat channel is active.

## Route context

Routes should encode enough context to survive refresh and browser history:

- `app` — app ID
- `artifact` / `item` / `workbook` — current domain object ID
- `server` — optional server scope
- `channel` / `conversation` — optional return context
- `mode` — `workspace` or `embedded`
- `return` — validated same-origin return path, never an arbitrary URL

Examples:

```text
/app.html#app=plexiscribe
/app.html#app=plexiscribe&artifact=123
/app.html#app=plexisum&workbook=456
/app.html#app=plexistash&item=789
/app.html#app=plexichat&server=42&channel=99
```

The parser must reject unknown app IDs, invalid IDs, and unsafe return paths.

## App switcher behavior

The Plexichat brand control has two related actions:

- click: open the universal PlexiSuite home
- chevron/secondary control: open the compact app switcher

Switching to another app stores the current safe context. Returning to
Plexichat restores the previous server/channel when it still exists and the
user still has access. It must gracefully fall back to the Plexichat home when
that context has been deleted or revoked.

## Embedded versus workspace

- `workspace`: full app home/editor with app-specific navigation.
- `embedded`: editor opened from a message or artifact card; provides a clear
  back-to-chat action and does not assume it owns the entire page.

Existing global editor entry points remain adapters until all callers use the
registry.

## Loading lifecycle

Workspace and embedded surfaces must use the existing Plexichat loading
helpers from `../../ui/loading.js` (prefer the normal `../../ui/index.js`
utility boundary) for initial fetches, saves, reconnects, and app switching.
Use a full loading block
for a page-level transition, an inline spinner for a local action, and an
existing skeleton only where the final layout is known. Embedded editors must
not inject a second global overlay that obscures the surrounding chat.

The active fetching container must expose `aria-busy="true"`; status text must
use `role="status"` or `aria-live="polite"`. The shared rendering helpers do
not add these accessibility attributes automatically, so each caller owns
setting and clearing them. Clear the loading state on both
success and failure, including aborted requests and reconnect exhaustion.
Loading indicators communicate progress only—they do not grant permission or
imply that a mutation has been persisted.

## Security rules

The client may hide unavailable actions for usability, but the backend remains
the authority for every read, write, share, download, and operation. Never put
permission decisions or storage paths in the route and never trust a client
supplied capability state.
