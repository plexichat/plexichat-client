# PlexiSuite app registry

The registry is the single source of truth for application identity in the
client. New apps must be added here instead of adding another chain of
`if (artifact_type === ...)` statements to `artifacts.js`.

## Manifest responsibilities

Every manifest defines:

- stable `id`
- user-facing `label`
- icon and accent color
- supported artifact types
- capability/feature key
- universal-home card metadata
- app-home route
- workspace route pattern
- new-item action identifier
- embedded and full-workspace support
- supported scopes (personal, conversation, server)
- settings and onboarding routes
- optional dependency state

The registry is descriptive. Capability availability still comes from the
backend; a manifest must not claim that an app is usable merely because it is
listed.

## Navigation modes

`workspace` is a full application surface with its own header, home, search,
and settings. `embedded` is a compatibility surface opened from a chat message
or artifact card. Both modes use the same artifact ID and permission checks.

## Adding an app

1. Add a manifest entry.
2. Add its product directory under `apps/<app-id>/`.
3. Define its home and workspace states.
4. Add capability and permission keys to the backend contract.
5. Add deep-link and denied/disabled states.
6. Add client tests before wiring it into the visible launcher.
