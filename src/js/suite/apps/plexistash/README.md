# PlexiStash

PlexiStash is a Google Drive-like personal and team vault. It reuses the
existing Plexichat binary/media storage layer, but adds its own organization,
sharing, metadata, and access-control domain. It must not become a second
unstructured upload list.

## Home

- My files/recent files
- Shared with me
- Shared by me
- Favorites
- Collections/folders
- Links
- Notes
- Tags and metadata search
- storage usage and upload status
- new folder, upload, link, and note actions

## Workspace

- breadcrumb and collection navigation
- list/grid view
- preview panel where safe
- file details, versions, sharing, and activity
- move/copy/favorite/tag actions
- clear permission state and inherited-access explanation
- return-to-chat action for items saved from a message

## Logical data model

A Stash item references an existing media object or an editable note/link:

- `stash_item`: identity, owner, type, title, description, collection, current
  version, and metadata
- `stash_collection`: personal/team folder-like container
- `stash_item_version`: immutable media/note version metadata
- `stash_item_tag`: normalized tag relation
- `stash_share` / `stash_acl`: explicit grants, inherited grants, links, and
  revocations
- `stash_audit_event`: security-sensitive history

The underlying bytes remain in Plexichat's media/storage layer. Stash owns
organization and authorization, not a parallel file store.

## RBAC and security requirements

- authorize every metadata read, preview, download, mutation, and share
- use opaque IDs, never client paths
- issue short-lived, scope-checked download URLs
- enforce collection inheritance explicitly
- distinguish discovery metadata from binary access
- validate size, MIME, filenames, archives, HTML, SVG, and previews
- isolate preview generation from the application process where needed
- support upload/download/share/revoke/version/delete audit events
- make trash, unlink, version deletion, and physical media deletion distinct
  operations
- prevent suspended users and revoked links from retaining access
- do not infer access from a client-side capability or stale item card

## Sharing scopes

- personal: owner-only unless explicitly shared
- server: inherited from server membership only when configured
- direct grant: explicit user or role grant
- shared link: expiring, revocable, optionally password/protected

The backend is authoritative. The client only hides actions for usability.
