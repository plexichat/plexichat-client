# PlexiStash

PlexiStash is a Drive-like vault for personal and team files. It reuses the PlexiChat media and storage layer for bytes and owns organization, sharing, metadata, and access control. It does not create a second unstructured upload list.

## Overview

Use PlexiStash to organize files, links, notes, and shortcuts into collections, share them with explicit grants or links, and control access through server-authoritative permissions. Bytes remain in the media layer; Stash manages metadata and authorization.

Key files:

- `workspace.js` — item workspace (details, tags, note editing, versions, grants, ticket-based downloads)
- `stash-home.js` — home dashboard, grid and list views, thumbnail previews, and filters
- `preview.js` — permission-checked inline previews
- `upload.js` — drag-and-drop upload
- `../../../api/stash.js` — REST wrappers for items, collections, versions, and tickets

## Home view

The Stash home shows your files across these sections:

- My files and recent files
- Shared with me
- Shared by me
- Favorites (pinned items)
- Collections and folders
- Links and notes
- Tags and metadata search
- Storage usage and upload status

Available actions include creating a folder, uploading a file, creating a link, and creating a note. You can switch between grid and list views; your preference is saved in `localStorage` under `plexisuite.stash.viewMode` (`stash-home.js:182`).

## Workspace view

When you open an item, the workspace shows:

- Breadcrumb and collection navigation
- List or grid view with an optional preview pane
- File details, versions, sharing settings, and activity
- Actions for move, copy, favorite, and tag
- Permission state and an explanation of inherited access
- A return-to-chat action for items that were saved from a message

The workspace re-fetches the full item on mount so that storage references and grants are authoritative, not derived from the list-card projection (`workspace.js:44`).

## Data model

A Stash item references an existing media object or an editable note or link. The logical tables are:

| Entity | Purpose |
| --- | --- |
| `stash_item` | Identity, owner, type, title, description, collection, current version, and metadata |
| `stash_collection` | Personal or team container (folder-like) |
| `stash_item_version` | Immutable version metadata for media or notes |
| `stash_item_tag` | Normalized tag relation |
| `stash_share` and `stash_acl` | Explicit grants, inherited grants, links, and revocations |
| `stash_audit_event` | History for security-sensitive actions |

Stash owns organization and authorization; the media layer owns bytes.

## Access control and security

The backend is authoritative for every read, preview, download, mutation, and share check. The client only hides unavailable actions.

Follow these requirements:

- Authorize every metadata read, preview, download, mutation, and share.
- Use opaque IDs; never expose client file paths.
- Issue short-lived, scope-checked download tickets (`createStashDownloadTicket` and `redeemStashDownloadTicket` in `workspace.js:350`).
- Enforce collection inheritance explicitly and explain it in the UI.
- Distinguish discovery metadata from binary access.
- Validate size, MIME type, filenames, archives, HTML, SVG, and previews.
- Isolate preview generation from the application process when required.
- Emit audit events for upload, download, share, revoke, version, and delete actions.
- Treat trash, unlink, version deletion, and physical media deletion as distinct operations.
- Prevent suspended users and revoked links from retaining access.
- Do not infer access from a client-side capability or a stale item card.

## Sharing scopes

PlexiStash supports these scopes:

- **Personal** — Owner-only unless explicitly shared.
- **Server** — Inherited from server membership only when configured.
- **Direct grant** — Explicit grant to a user or role with permissions such as `view_metadata`, `preview`, `download`, or `edit`.
- **Shared link** — Expiring, revocable link that can require a password.

## Implementation status

The server backend is complete, including items, collections, versions, grants, download tickets, and the cleanup job.

On the client:

- Implemented: `apps/plexistash/workspace.js` renders item details, tag and description editing, note editing, version history with per-version downloads, grants (add and revoke), pin toggling, and the permission-checked ticket flow. The launcher renders item rows, pin toggling, and opens the workspace. Thumbnails use a permission-checked resolver with an in-memory cache until expiry (`stash-home.js:225`).
- Not yet implemented: The universal home grid and list view and per-item previews in the universal home remain future work. The workspace reuses shared loading helpers (`renderSpinner` from `../../../ui/loading.js`) for version fetches.
