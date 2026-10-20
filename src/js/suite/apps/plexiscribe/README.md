# PlexiScribe

PlexiScribe is the writing and document app in PlexiSuite. It promotes the existing document editor from a modal artifact editor into a complete app surface. The backend feature flag is `plexiscribe`.

## Home

The home surface helps you find and create documents:

*   Shows recent documents with last editor and updated time.
*   Shows pinned documents and shared-with-me documents.
*   Provides templates for meeting notes, proposal, project brief, and transcript cleanup.
*   Searches title, summary, and metadata with server-side pagination.
*   Offers new-document and import actions.
*   Explains document sharing and live collaboration during onboarding.

Search metadata must not require you to download full document contents.

## Workspace

The workspace provides a full document route, not an overlay on chat:

*   Displays an app-specific header and breadcrumb, plus document title, save and sync state, collaborators, comments, and the share action.
*   Embeds the existing editor in a full workspace route with clear **Back to PlexiSuite** and **Back to Plexichat** actions.
*   Shows a read-only state when the user lacks `artifact.edit`.
*   Shows capability and offline indicators and reuses the core loading primitives `renderLoadingBlock`, `renderSpinner`, and skeleton helpers. Set `aria-busy` and use polite live regions for save and reconnect states.
*   Uses the gateway at `/gateway` in `plexichat/src/api/websocket/gateway.py:261` with artifact opcodes `60`–`63` from `plexichat/src/api/websocket/opcodes.py:40`.

## Data

*   The existing `plexiscribe` artifact remains the persistence identity. Large revisions should use snapshots plus ordered operations instead of unbounded payload replacement.
*   Use `channel_type` for any discussion channel. See `plexichat/src/api/schemas/servers.py:87`.
*   Message data that references documents includes `read_by` as `List[ReaderInfo]` with `id`, `username`, and `avatar_url` in `plexichat/src/api/schemas/messages.py:84`. `MessageResponse` also includes `deleted`, `mentions`, and `poll` fields.
*   Presence for collaborators is gated. `GET /users/{id}/presence` returns `404` when you cannot view the target. See `plexichat/src/api/routes/presence.py:379`.

## Related routes

When you add document comment threads or history, handle these existing endpoints instead of assuming they do not exist:

*   `POST /channels/{id}/messages/bulk-delete` for bulk deletion with `BulkDeleteRequest` in `plexichat/src/api/schemas/messages.py:61`.
*   `GET /media/proxy?url={url}` for proxied external images in `plexichat/src/api/routes/media.py:465`.
*   `PUT /users/@me/settings/bulk` for bulk settings updates in `plexichat/src/api/routes/settings.py:147`.

## Compatibility

`window.openPlexiscribe` and `window.createPlexiscribe` remain supported for message attachments. They delegate to embedded mode, while the app home uses workspace mode through the registry in `../registry/`.

## Configuration

PlexiScribe uses the standard Plexichat config keys: `server.host` at `plexichat/src/config_defaults.py:70`, `api_prefix` at `plexichat/src/config_defaults.py:130`, `tls` at `plexichat/src/config_defaults.py:618`, and `aiortc` as the SFU default at `plexichat/src/config_defaults.py:396`. Deploy with Postgres `18-alpine`, Valkey `9.1.1`, and Python `3.14`.
