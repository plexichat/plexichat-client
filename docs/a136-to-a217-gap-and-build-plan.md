# Client `1.0.0a136` against server `1.0.0a217`

What the web client is missing, what it is not, and how an `a137` build would go out.

## Where things stand

| | Value | Source |
| --- | --- | --- |
| Client version | `1.0.0a136` | `package.json`, `public/config.js`, `src/js/api/core.js` fallback |
| Client HEAD | `a22f5d9` | `chore: bump client to 1.0.0a136` (2026-11-08) plus one UI fix and a CI cache change |
| Server | `1.0.0a217` | `GET /api/v1/version` |
| Server's minimum supported client | `1.0.0a136` | `GET /api/v1/version`, `POST /api/v1/version/negotiate` |

Negotiation was broken until 2026-11-10: the deployment pinned
`versioning.min_supported_version: 1.0.0a184`, a floor above every client ever
published, so `a136` was answered `426` on every request. The floor is now
`1.0.0a136` and `negotiate` answers `200 compatible` for this client. **No client
change is needed to be served again** — the a136 build is compatible with a217.

## Compatibility: what the server changed since a136

Four commits touched `src/api/routes` after the client's a136 release
(2026-11-08 17:17 UTC):

- `402dc2da` perf(api): keep blocking auth work off the event loop — internal,
  same request/response shapes.
- `d58efab1` refactor(api): split and harden artifact routes — module split.
- `9b1cd891` refactor(api): split and harden avatar routes — module split.
- `e9f3d0c9` fix(messaging): repair dangling server-channel conversations —
  data repair.

None of them removes or renames a path the client calls: on a217,
`GET /artifacts/{id}` answers `401` unauthenticated and `GET /avatars/users/{id}`
answers `200` -- both routes are mounted, and a missing route answers `404`.
The live gate exercises the messaging surface too (49-60 checks, 0 failures).
So a137 is a feature release, not a compatibility fix.

## What the client does not implement

Method: every route decorator under `plexichat/src/api/routes` (389 paths across
the mounted routers) was normalised to its first two segments and matched against
every quoted path in `plexichat-client/src`. Groups with no reference were then
checked by hand against the route file and the client module, because a mount
prefix makes some of them look missing when they are not — `ws-ticket` is mounted
under `/auth` and the client does call `/auth/ws-ticket`, and blocking is
`/relationships/block` rather than `/blocked-users`.

Confirmed user-facing gap:

| Route | Where | What the client has |
| --- | --- | --- |
| `GET /auth/devices` | `auth/devices.py` | Nothing: no device list at all |
| `PATCH /auth/devices/{id}` | same | — |
| `DELETE /auth/devices/{id}` | same | — |
| `POST /auth/devices/trust`, `/untrust` | same | — (blocked: see below) |

The client's session screen (`src/js/api/sessions.js`) lists and revokes
`/auth/sessions`, which is a different object. Device trust is what lets a
second-factor prompt be skipped on a known device, so the feature exists server
side and has no UI: this is the one gap worth a release.

The trust/untrust routes take a device *fingerprint*, and `GET /auth/devices`
returns only id, name, type, trusted flag and timestamps -- so a client can list,
rename and forget devices but cannot trust one it did not sign in from. Trusting
the current device is the login-time "Remember this device" flow. Exposing the
fingerprint on the list, or taking a device id on the trust routes, is a
server-side follow-up; until then the UI ships list/rename/forget and says so.

Minor, worth a look while in there: `GET /voice/channels` exists on the server
(`src/api/routes/voice.py`) and the client only calls `/voice/ice-servers`; and
`GET /storage/usage` has no caller (the client uses `/storage/quota`).

Everything else the coverage scan flagged is instance administration served by
the server's own dashboard, not the web client:

- `/admin/*` (`badges`, `tiers`, `users`, `plexijoin/*`, `approvals`, `tickets`,
  `audit/logs`, `blocked-users`, `blocked-hashes`, `database/migrations`,
  `security/*`, `hash-reports`, `message-reports`, `user-reports`), plus `/ui`
  and `/ui-dashboard` — the admin surface has its own pages.
- `/Join`, `/join-request`, `/federation/*` — instance-to-instance federation
  endpoints authenticated by signature headers, not by a browser session.
- `/artifact-event`, `/artifact-op` — artifact service event endpoints.

## Build plan for `1.0.0a137`

1. **Scope**: device management (list, rename, forget) in the existing sessions
   settings pane, calling those routes. Do not raise
   `versioning.min_supported_version` — a137 does not require it, and raising it
   would strand every a136 client, which is exactly the failure fixed on
   2026-11-10.
2. **Version bump**: `package.json`, `package-lock.json`, `public/config.js`,
   the `1.0.0a136` fallback in `src/js/api/core.js`, and the built
   `dist/config.js`. The `versioning` doc in the backend and the landing
   `Current versions` line move only after the client artifact exists.
3. **Checks before tagging**: `npm run lint`, `npm test` (Playwright chromium),
   `npm run build`, `npm run audit`. The build must regenerate `dist/` and every
   `.gz` twin — the release job refuses compressible assets without one.
4. **Publish**: annotated tag `1.0.0a137` pushed to the client repo runs the
   `build_and_push` image job and `release:create_release`. The image is what the
   deployment serves.
5. **Landing**: bump `client` in the `Current versions` line, the page footers
   (`scripts/normalize-footers.py`) and `deploy.sh`/`deploy.sh.ps1`, then
   `bash scripts/deploy-site.sh --target plexichat:/srv/plexichat-landing`. The
   `check-published-site` gate fails on drift, so the bump and the publish go
   together.
6. **Verify live**: `POST /version/negotiate` with `client_version: "1.0.0a137"`
   must answer `200` and `compatible: true`; the served footer must read
   `1.0.0a137`; `GET /version` must still report minimum `1.0.0a136`.

## Not in this plan

Admin surfaces, federation management and the artifact event endpoints stay out
of the web client: they are operator features with their own UI, and porting them
would add a large surface that the client has no permission model for.
