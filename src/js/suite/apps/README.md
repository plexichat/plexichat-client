# PlexiSuite app surfaces

Each directory below represents a product surface, not a separate backend.
Every app must provide a home and a workspace, even when the first workspace
is an adapter around an existing editor.

## Common app contract

Each app supplies:

- `Home` — recent, pinned, shared, templates, search, and new-item flow.
- `Workspace` — full editor/viewer with app-specific navigation.
- `EmptyState` — useful first-run guidance and a creation action.
- `LoadingState` — reuse the core `renderSpinner`, `renderLoadingBlock`,
  `renderInlineLoading`, `renderMenuLoading`, `showElementLoading`, and
  existing skeleton helpers; add no app-local spinner animation.

Loading states must be scoped to the app or section being fetched, preserve
layout when a skeleton is appropriate, set `aria-busy`, and announce meaningful
status text politely. Workspace, embedded, save, and reconnect states should
all use the same core primitives so the suite feels consistent with
Plexichat.
- `DeniedState` — permission-aware explanation without leaking metadata.
- `UnavailableState` — config/license/dependency explanation from capabilities.
- `Onboarding` — first-use guidance and safe sample/template creation.
- `Settings` — app preferences, not duplicated account/security settings.
- `DeepLinks` — stable app and artifact routes.
- `EmbeddedAdapter` — optional chat attachment/editor compatibility mode.

## Shared visual principles

Apps share shell tokens, typography, focus states, toast behavior, and
accessibility rules. They should still have a distinct accent color, icon,
empty-state language, and toolbar vocabulary.

## Shared backend assumptions

Apps use Plexichat for auth, artifact identity, storage, permissions,
notifications, and realtime transport. App-specific APIs should remain behind
`PlexiAPI` conventions and return structured `{ error }` results like existing
client helpers.
