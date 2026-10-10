# Profile settings

Manage your avatar, account fields, and presence.

## Overview

The profile module handles avatar uploads with a preview modal, account field edits for username, email, and password, and status/presence updates. Avatar uploads use `PlexiAPI.uploadAvatar()`, account edits use `PATCH /users/@me` via `PlexiAPI.updateMe()`, and presence updates use `PUT /users/@me/presence`. See `plexichat-client/src/js/api/users.js:219` and `plexichat-client/src/js/api/users.js:42`.

Related code: `plexichat-client/src/js/settings/profile/index.js:17`, `plexichat-client/src/js/settings/profile/edit.js:19`, `plexichat-client/src/js/settings/profile/status.js:18`.

## Files

| File | Description |
|------|-------------|
| `index.js` | Avatar setup and preview modal, plus account display updates. |
| `edit.js` | Edit modal for username, email, password, and the 2FA password gate. |
| `status.js` | Custom status and presence handlers, plus user ID copy. |

## Exports

### `index.js`

| Export | Description |
|--------|-------------|
| `setupAvatar()` | Binds the change-avatar button and file input. Validates file size (max 5 MB) and MIME type (`image/*`), then opens the preview modal. See `index.js:17`. |
| `showAvatarPreviewModal(file)` | Creates or reuses `#avatar-preview-modal`, sets up zoom, drag, and touch positioning, and uploads via `PlexiAPI.uploadAvatar(file)` when you click Upload. On success, invalidates `GET /users/@me` cache and refreshes the avatar. See `index.js:48`. |
| `updateAccountDisplay()` | Updates `#account-username`, `#account-email`, `#account-id`, and `#account-avatar` from `currentUser`. See `index.js:249`. |
| `currentUser` | Re-export from `plexichat-client/src/js/settings/state.js`. |

### `edit.js`

| Export | Description |
|--------|-------------|
| `showEditModal(field)` | Shows `#edit-modal` for `field`. Accepted values: `username`, `email`, `password`, `2fa-password`. Sets the input type and label and focuses the input. See `edit.js:19`. |
| `showPasswordModal()` | Convenience wrapper that calls `showEditModal('password')`. See `edit.js:73`. |
| `handleEditSubmit(e)` | Handles the edit form submit. Validates required fields, builds the payload, calls `PlexiAPI.updateMe(data)`, and reloads the user on success. See `edit.js:85`. |

`handleEditSubmit()` payload rules:

* `2fa-password` — closes the edit modal and calls `doEnable2FA(password)` from `plexichat-client/src/js/settings/security/twofa.js:76`. It does not call `updateMe` directly.
* `password` — requires `current_password` from `#current-password`. Sends `{ password, current_password }`.
* `username` or `email` — sends `{ [field]: value }`.

Errors from `updateMe` are mapped: `401` is Invalid current password, `409` is Username or email already taken, `400` is Invalid input.

### `status.js`

| Export | Description |
|--------|-------------|
| `handleStatusSubmit(e)` | Saves the combined status, custom status, and emoji. Persists the selected status to `localStorage` key `plexichat-connected-status`, calls `PlexiAPI.updatePresence(status, customStatus, customEmoji)`, and notifies `WebSocketManager.updatePresence()` if connected. See `status.js:18`. |
| `handlePresenceSubmit(e)` | Saves the presence status only. Same persistence and `WebSocketManager` notification as `handleStatusSubmit` but without custom status or emoji. See `status.js:49`. |
| `copyUserId()` | Copies `currentUser.id` to the clipboard and shows a toast. See `status.js:77`. |

## API endpoints

| Method | Path | Used by |
|--------|------|---------|
| `PATCH` | `/users/@me` | `PlexiAPI.updateMe()` for username, email, and password changes. See `plexichat-client/src/js/api/users.js:42`. |
| `PUT` | `/users/@me/presence` | `PlexiAPI.updatePresence()` for `online`, `idle`, `dnd`, or `offline` plus optional `custom_status` and `custom_emoji`. See `plexichat-client/src/js/api/users.js:219`. |
| `GET` | `/users/:userId/presence` | Presence reads (via `getPresence`). Returns `404` when the user does not exist or presence is not available. See `plexichat-client/src/js/api/users.js:231`. |
| `POST` | `/users/@me/avatar` (via `uploadAvatar`) | Avatar upload from `showAvatarPreviewModal`. |

## UI elements

| Element ID | Description |
|------------|-------------|
| `change-avatar-btn`, `avatar-input` | Trigger and file input for avatar selection. |
| `avatar-preview-modal`, `avatar-preview-img`, `avatar-crop-container`, `avatar-zoom`, `avatar-result-preview`, `upload-avatar-btn`, `avatar-error` | Preview modal, crop area, zoom control, result preview, upload button, and error text. |
| `edit-modal`, `edit-modal-title`, `edit-label`, `edit-input`, `password-confirm-group`, `current-password`, `edit-error` | Edit modal and its fields. |
| `custom-status`, `custom-emoji`, `presence-status` | Inputs for status and presence forms. |

## Example

```js
import { setupAvatar } from './plexichat-client/src/js/settings/profile/index.js';
import { handleEditSubmit } from './plexichat-client/src/js/settings/profile/edit.js';
import { handleStatusSubmit } from './plexichat-client/src/js/settings/profile/status.js';

setupAvatar();
document.getElementById('edit-form')?.addEventListener('submit', handleEditSubmit);
document.getElementById('status-form')?.addEventListener('submit', handleStatusSubmit);
```
