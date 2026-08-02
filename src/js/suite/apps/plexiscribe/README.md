# PlexiScribe

PlexiScribe is the writing/document app. The current editor is valuable but
must be promoted from a modal artifact editor into a complete app surface.

## Home

- recent documents with last-editor and updated time
- pinned documents
- shared-with-me documents
- templates: meeting notes, proposal, project brief, transcript cleanup
- search title/summary/metadata with server-side pagination
- new document and import actions
- onboarding explaining document sharing and live collaboration

## Workspace

- app-specific document header and breadcrumb
- document title, save/sync state, collaborators, comments, and share action
- existing toolbar/editor embedded in a full workspace route
- clear `Back to PlexiSuite` and `Back to Plexichat` actions
- read-only state for missing `artifact.edit`
- capability and offline indicators

## Data

The existing `plexiscribe` artifact remains the persistence identity. Large
revisions should eventually use snapshots plus ordered operations rather than
unbounded payload replacement. Search metadata must not require downloading
full document contents.

## Compatibility

`window.openPlexiscribe` and `window.createPlexiscribe` remain supported for
message attachments. They should delegate to embedded mode while the app home
uses workspace mode.
