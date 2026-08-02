# Universal PlexiSuite home

The universal home is the top-level launcher for authenticated work. It is not
a replacement for the Plexichat communication home; Plexichat remains one of
the app cards and the default core experience.

## Universal home sections

1. **Welcome/context header** — user name, current workspace, notification
   summary, and a compact app switcher.
2. **Continue working** — recently opened artifacts across all apps.
3. **Quick create** — app-specific creation actions filtered by capabilities
   and permissions.
4. **Your apps** — Plexichat, PlexiScribe, PlexiScript, PlexiBoard, PlexiStash,
   and PlexiSum cards.
5. **Shared with you** — artifacts/items shared by another user or server.
6. **Pinned** — user-pinned apps and artifacts.
7. **Activity** — cross-app changes, comments, mentions, and share events.
8. **Search** — one entry point that searches permitted metadata only.
9. **System state** — disabled, licensed, unavailable, storage, and sync
   notices; never expose an app as available when the backend says otherwise.

## Every app also has its own home

The launcher is not a substitute for app identity. Selecting an app enters its
own home route with app-specific navigation, empty states, templates, search,
settings, onboarding, and recent/pinned/shared views. The universal home should
remember the last app and last safe context, but browser routes remain the
source of truth after refresh.

## Loading and partial results

Use the existing core UI loading helpers instead of introducing a launcher-only
spinner. The initial universal-home mount should use `renderLoadingBlock` or
`showElementLoading`; section refreshes should use the existing inline loading
or skeleton helpers appropriate to the final section geometry. Mark the home or
active section `aria-busy="true"` while fetching and provide a polite status
message. When one section fails, remove only that section's loading state and
show its existing error/empty-state treatment; do not leave a stale spinner
covering healthy sections.

## Data contract

The first implementation can aggregate existing artifact and user APIs. It
must not load every artifact into memory. Use bounded, paginated sections:

- recent: small limit ordered by updated time
- pinned: explicit user pins
- shared: permission-filtered server query
- activity: cursor pagination
- search: debounced, server-side, permission-filtered

Partial failure is allowed. If one app's data is unavailable, render the rest
and show an inline app-specific status rather than failing the entire home.

## Empty states

Every section needs a useful action:

- no recent items: explain how to create the first item
- no shared items: explain how sharing works
- app disabled: explain whether config, license, or dependency is responsible
- no search results: offer a clear-filter action
- offline: show cached items and mark mutations as pending

## Mobile behavior

The universal home must work as a full-page surface on mobile. The app switcher
should be reachable from the Plexichat brand control and must not depend on a
hover-only interaction.
