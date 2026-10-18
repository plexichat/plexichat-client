# Notes module

Manage personal notes with local storage and optional cloud sync. You fall back to local storage when the server notes channel is unavailable.

## Files

| File | Purpose |
|------|---------|
| `index.js` | Open the notes view, manage the local cache, and track load state |
| `cloud.js` | Load notes from cloud settings and handle create and edit operations |
| `render.js` | Render note HTML and handle edit and delete interactions |

## Exports

### `index.js`

| Function | Description |
|----------|-------------|
| `openPersonalNotes()` | Open the notes view and select the notes channel |
| `loadPersonalNotes()` | Load notes from cache or cloud and render the list |
| `getPersonalNotes()` | Return cached notes, or load them from `localStorage` if not cached |
| `savePersonalNotes(notes)` | Save notes to `localStorage` and sync them to cloud settings |
| `isPersonalNotesLoaded()` | Return whether the cloud load has completed |
| `setPersonalNotesLoaded(v)` | Set the cloud load state |

Storage keys:

* `plexichat_personal_notes` — JSON array of notes.
* `plexichat-last-channel-id` — Last selected channel ID.

The notes channel uses `channel_type: 'notes'`. Do not use the `type` field. See `plexichat/src/api/schemas/servers.py:85`.

### `cloud.js`

| Function | Description |
|----------|-------------|
| `loadPersonalNotesFromCloud()` | Load notes from cloud settings and merge them with local notes |
| `sendPersonalNote(content)` | Create or edit a note locally or through the API |

Cloud sync behavior:

* Call `PlexiAPI.getSetting('personal_notes')` to load and `PlexiAPI.setSetting('personal_notes', value)` to save.
* Merge cloud and local notes by `id`. Keep the entry with the newer `edited_at` or `created_at` value.
* Request `GET /users/@me/notes` to resolve the server notes channel. If the server returns a channel ID, call `selectChannel(id)`. Otherwise fall back to the local channel ID `personal-notes`.
* When a server channel is active, call `PlexiAPI.sendMessage` for new notes and `PlexiAPI.editMessage` with an optimistic-concurrency token (`edited_at` or `created_at`) for edits.

### `render.js`

| Function | Description |
|----------|-------------|
| `createNoteHTML(note)` | Return HTML for a single note |
| `setupNoteEventHandlers(element, note)` | Bind edit and delete handlers to a note element |
| `startEditNote(note)` | Enter edit mode for a note |
| `deleteNote(noteId)` | Delete a note after confirmation |

Rendering details:

* Escape HTML with `escapeHtml` and CSS selectors with `escapeCssSelector`.
* Use `AppState.currentUser` for the avatar and display name.
* Use `AppState.currentChannel` to choose between the local path and the API path.

## Workflow

To open and render personal notes:

1. Call `openPersonalNotes()`.
2. Request `GET /users/@me/notes` to resolve the notes channel.
3. Call `selectChannel(id)` if a server channel exists. Otherwise set a local channel with `id: 'personal-notes'` and `channel_type: 'notes'`.
4. Call `loadPersonalNotesFromCloud()` to merge cloud notes into the local cache.
5. Call `savePersonalNotes()` to persist the merged result.
6. Render the list with `createNoteHTML` and attach handlers with `setupNoteEventHandlers`.

## Related code

* `plexichat-client/src/js/friends/notes/index.js` — View and cache logic
* `plexichat-client/src/js/friends/notes/cloud.js` — Cloud sync logic
* `plexichat-client/src/js/friends/notes/render.js` — Rendering logic
