# Notes Module

Personal notes management with local/cloud sync.

## Exports

### `index.js`
- `openPersonalNotes()` - Open personal notes view
- `loadPersonalNotes()` - Load and render personal notes
- `getPersonalNotes()` - Get cached personal notes
- `savePersonalNotes(notes)` - Save personal notes to localStorage

### `cloud.js`
- `loadPersonalNotesFromCloud()` - Load notes from cloud storage
- `sendPersonalNote(content)` - Send/save a personal note (local or API)

### `render.js`
- `createNoteHTML(note)` - Create HTML for a note
- `setupNoteEventHandlers(element, note)` - Setup edit/delete handlers
- `startEditNote(note)` - Start editing a note
- `deleteNote(noteId)` - Delete a note

## Files

- `index.js` - Main notes functions
- `cloud.js` - Cloud sync and note sending
- `render.js` - Note rendering and event handlers