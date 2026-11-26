# PlexiScript

PlexiScript is the code and technical-file app in PlexiSuite. It provides a focused workspace for scripts and technical files instead of showing a code editor as an overlay on chat. The backend feature flag is `plexiscript`.

## Home

The home surface helps you find and create code:

*   Shows recent scripts and files with project and workspace grouping.
*   Provides language and file-type filters plus pinned and shared code.
*   Offers templates and starter files.
*   Provides new-script, import, and open-from-Stash actions.
*   Explains collaboration, read-only sharing, and safe editing during onboarding.

## Workspace

The workspace provides a full file route:

*   Displays the project and file breadcrumb plus language, branch or version, save and sync state, collaborators, and share controls.
*   Embeds the existing CodeMirror editor in a full app route.
*   Shows explicit read-only and permission explanations.
*   Supports safe import, export, and download actions.
*   Preserves return-to-chat context when opened from an attachment.

Reuse the core loading primitives `renderLoadingBlock`, `renderSpinner`, and `showElementLoading` from `plexichat-client/src/js/ui/loading.js`. Scope loading to the file that is fetching, preserve layout with skeletons when the geometry is known, and announce state with `aria-busy` and polite live regions.

## Security

Code content is untrusted data. Preview and syntax highlighting must not execute it. Any future execution feature needs a separate sandbox. Do not imply execution from the editor.

## Data and realtime

*   The artifact remains the identity for files. Use `channel_type` for discussion channels. See `plexichat/src/api/schemas/servers.py:87`.
*   `MessageResponse.read_by` is `List[ReaderInfo]` with `id`, `username`, and `avatar_url` in `plexichat/src/api/schemas/messages.py:84`.
*   Presence for collaborators follows `GET /users/{id}/presence` returning `404` for non-visible targets in `plexichat/src/api/routes/presence.py:379`.
*   Realtime edits use the gateway at `/gateway` in `plexichat/src/api/websocket/gateway.py:261` and the readiness probe at `GET /api/v1/ready` in `plexichat/src/api/routes/health.py:18`. Required artifacts opcodes are `60 ARTIFACT_SUBSCRIBE`, `61 ARTIFACT_UNSUBSCRIBE`, `62 ARTIFACT_OP`, and `63 ARTIFACT_SYNC` from `plexichat/src/api/websocket/opcodes.py:40`. The sum workbook opcodes `64`–`67` are reserved for PlexiSum but share the same gateway. Required intents are `20 ARTIFACTS` and `21 SUMS` from `plexichat/src/core/events/types.py:120`.

## Related routes

When you add code review threads or file comments, use these existing endpoints:

*   `POST /channels/{id}/messages/bulk-delete` and `GET /channels/{id}/messages/last-read` for message management.
*   `GET /media/proxy?url={url}` at `plexichat/src/api/routes/media.py:465` for external image previews.
*   `PATCH /webhooks/{id}` and `POST /webhooks/{id}/regenerate-token` at `plexichat/src/api/routes/webhooks.py:59` for webhook management.
*   `PUT /users/@me/settings/bulk` at `plexichat/src/api/routes/settings.py:147` for bulk settings updates.

Rate limits default to `25000` global, `10000` per user, and `5000` per IP per `60` seconds in `plexichat/src/config_defaults.py:270`. The server rejects wildcard `*` and `users.*` for roles at `plexichat/src/api/routes/admin/roles.py:200`.

## Compatibility

`window.openPlexiscript` and `window.createPlexiscript` remain as embedded-mode adapters during migration. The registry in `../registry/` owns workspace navigation.
