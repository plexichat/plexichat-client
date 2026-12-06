# Universal PlexiSuite home

The universal home is the top-level launcher for authenticated work. It is not a replacement for the PlexiChat communication home. PlexiChat remains an app card and the default core experience.

## Overview

Use the universal home to continue recent work, discover apps, and search across artifacts that you have permission to see. Every app also has its own home route for app-specific navigation, search, templates, and settings.

Related code:

- `home.types.js` — `SuiteHomeItem`, `SuiteHomeState`, and query types
- `../launcher.js` — universal home rendering, feeds, and domain homes
- `../registry/app-manifests.js` — app catalog that drives cards and routes
- `../shared/navigation.js` — route parsing and hash helpers

## Sections

The universal home renders these sections in order:

1.  **Welcome and context header** — Your name, current workspace, notification summary, and a compact app switcher.
2.  **Continue working** — Recently opened artifacts across all apps.
3.  **Quick create** — App-specific creation actions, filtered by capabilities and permissions.
4.  **Your apps** — Cards for PlexiChat, PlexiScribe, PlexiScript, PlexiBoard, PlexiStash, and PlexiSum.
5.  **Shared with you** — Artifacts and items shared by another user or server.
6.  **Pinned** — Apps and artifacts that you pinned.
7.  **Activity** — Cross-app changes, comments, mentions, and share events.
8.  **Search** — A single entry point that searches permitted metadata only.
9.  **System state** — Disabled, licensed, unavailable, storage, and sync notices. Do not expose an app as available when the backend reports otherwise.

## App homes versus the universal home

Selecting an app navigates to that app's home route. Each app home provides its own navigation, empty states, templates, search, settings, onboarding, and recent, pinned, and shared views.

The universal home remembers the last app and the last safe context, but browser routes remain the source of truth after refresh (`../shared/navigation.js:32`). If a previously selected context was deleted or revoked, the app falls back to the PlexiChat home.

## Loading and partial results

Reuse the existing core loading helpers. Do not introduce a launcher-only spinner.

- For the initial mount, use `renderLoadingBlock` or `showElementLoading` from `../../ui/loading.js`.
- For section refreshes, use the inline loading or skeleton helper that matches the final section geometry.
- Set `aria-busy="true"` on the home or the active section while fetching, and provide a polite status message (`role="status"` or `aria-live="polite"`).
- If one section fails, clear the loading state for that section only and show its error or empty state. Do not leave a stale spinner over healthy sections. The launcher clears `aria-busy` through `setContainerLoading` in `../launcher.js:412`.

## Data contract

The first implementation can aggregate existing artifact and user APIs, but it must not load every artifact into memory. Use bounded, paginated sections:

| Section | Query |
| --- | --- |
| Recent | Small limit ordered by update time |
| Pinned | Explicit user pins |
| Shared | Permission-filtered server query |
| Activity | Cursor pagination |
| Search | Debounced, server-side, permission-filtered request |

Paginate through the API wrappers in `../../api/suite.js` and `../../api/artifacts.js`. Partial failure is allowed. If one app's data is unavailable, render the remaining sections and show an inline, app-specific status instead of failing the entire home.

Search debouncing uses the shared gate in `../shared/search.js:37` (`createDebounceGate`), not an ad-hoc `setTimeout`.

## Empty states

Every section needs an actionable empty state:

- **No recent items** — Explain how to create your first item.
- **No shared items** — Explain how sharing works.
- **App disabled** — Explain whether a configuration, license, or dependency caused the state.
- **No search results** — Offer a clear-filter action.
- **Offline** — Show cached items and mark mutations as pending. Stash and Sum can render local drafts when offline (`apps/plexisum/local-drafts.js`).

## Mobile behavior

The universal home must work as a full-page surface on mobile. Open the compact app switcher from the PlexiChat brand control (chevron or secondary control). Do not depend on a hover-only interaction. Clicking the brand control itself opens the universal home.
