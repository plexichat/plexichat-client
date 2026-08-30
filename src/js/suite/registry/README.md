# PlexiSuite app registry

The registry is the single source of truth for application identity on the client. Add new apps here instead of adding another `if (artifact_type === ...)` branch to `artifacts.js`.

## Overview

The registry provides a declarative catalog that the launcher, navigation, and home surfaces consume. The server overlays capability and availability state at runtime; the manifest never claims that an app is usable merely because it is listed.

Related code:

- `app-manifests.js` — frozen manifest array `PLEXISUITE_APP_MANIFESTS` and lookup helpers
- `registry.types.js` — `SuiteAppManifest`, `SuiteScope`, and `SuiteCapabilityState` typedefs
- `../shared/navigation.js` — route parsing that validates against the registry

## Manifest responsibilities

Each manifest in `app-manifests.js:8` defines these fields:

| Field | Description |
| --- | --- |
| `id` | Stable, lowercase app identifier. |
| `label` | User-facing display name. |
| `icon` | Phosphor icon class without the `ph-` prefix. |
| `color` | Stable theme token, not a raw CSS value. |
| `artifactTypes` | Artifact types that the app opens. |
| `capability` | Backend capability or feature key. `null` for PlexiChat, which has no gate. |
| `homePath` | Universal-home card route (hash). |
| `workspacePath` | Workspace route pattern with a `:artifactId` placeholder. |
| `settingsPath` | App settings route, or `null` when the app has no settings section. |
| `onboardingPath` | App onboarding route. |
| `createAction` | Stable action identifier for the new-item flow, or `null`. |
| `scopes` | Supported scopes: `personal`, `conversation`, and `server`. |
| `supportsEmbedded` | Whether chat can open an embedded editor. |
| `supportsOffline` and `offlineReady` | Whether an offline workspace is planned and whether it is usable. |

The registry is descriptive. Capability availability comes from the backend in `../../api/suite.js`. For example, PlexiScribe is `plexiscribe` and PlexiBoard is `artifacts_whiteboard`; the manifest must not override the server.

## Navigation modes

Each app declares the navigation modes that it supports:

- **Workspace** — A full application surface with its own header, home route, search, and settings. This is the default mode (`mode=workspace` is omitted from the hash).
- **Embedded** — A compatibility surface opened from a chat message or artifact card. It provides a back-to-chat action and does not assume that it owns the entire page.

Both modes use the same artifact ID and the same permission checks. Use `objectParamForApp` in `../shared/navigation.js:26` to select the correct hash parameter (`item` for PlexiStash, `workbook` for PlexiSum, `artifact` otherwise).

## Add a new app

To add an app to PlexiSuite, complete these steps:

1.  Add a frozen manifest entry to `PLEXISUITE_APP_MANIFESTS` in `app-manifests.js`. Include `id`, `label`, `icon`, `color`, `artifactTypes`, `capability`, routes, `createAction`, `scopes`, and the embedded and offline flags.
2.  Create the product directory at `../apps/<app-id>/` and implement its home and workspace modules.
3.  Define the app's home and workspace states and wire them through `../launcher.js`.
4.  Add capability and permission keys to the backend contract and expose them through `getSuiteApps` in `../../api/suite.js`.
5.  Add deep-link routes and the denied and disabled states (unknown app IDs fall back to the universal home in `../shared/navigation.js:51`).
6.  Add client tests that cover the manifest, navigation, and home rendering before wiring the app into the visible launcher.

Do not add new apps by branching on artifact type in chat code. Use the registry helpers `getSuiteAppManifest` and `getSuiteAppForArtifactType` (`app-manifests.js:116`).
