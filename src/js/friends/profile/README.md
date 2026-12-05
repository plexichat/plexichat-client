# Profile module

Display user profiles and populate user information in list elements.

## Files

| File | Purpose |
|------|---------|
| `index.js` | Render the profile modal and load user data |
| `private-note.js` | Private-note section in the profile modal (viewer-only, other users) |

## Exports

| Function | Description |
|----------|-------------|
| `showUserProfile(userId)` | Open the profile modal for a user and load full profile data |
| `loadUserInfo(userId, element)` | Populate username and avatar in a list element |

## Load user info

`loadUserInfo` enriches a list item with user data:

1. Call `getCachedUser(userId)`.
2. On cache miss, call `PlexiAPI.getUser(userId)` and store the result with `cacheUser(user)`.
3. Update `.friend-name` with `user.username`.
4. Render the avatar with `renderAvatar(avatarEl, user)`.

## Show a profile

`showUserProfile` opens `user-profile-modal` immediately and shows a loading state in `profile-username`, then fetches data:

1. Call `PlexiAPI.getUser(userId)` for full user data.
2. Call `PlexiAPI.getPresence(userId)` for presence.
3. Render the avatar, presence indicator, and `created_at`.

### Presence

* Read `presence.status` for the dot and format the label with `formatStatusText(status, custom_status)`.
* Handle `404` from `GET /users/{id}/presence` as no access, not as offline. You need a friendship or a shared server to view presence. See `plexichat/src/api/routes/presence.py:379`.

### Actions

Actions depend on `AppState.relationships` and whether the profile belongs to the current user. The modal closes before the action runs.

| Relationship status | Buttons |
|---------------------|---------|
| Self | "This is you!" label |
| `friend` | Send Message, Remove Friend, Report |
| `pending_incoming` | Accept, Decline |
| `pending_outgoing` | Cancel Request |
| `blocked` | Unblock |
| None | Add Friend, Block, Report |

You handle actions with `openDM`, `sendFriendRequest`, `blockUser`, `removeFriend`, `acceptFriendRequest`, `declineFriendRequest`, `cancelFriendRequest`, `unblockUser`, and `showReportUserModal`.

### Private notes

`initProfilePrivateNote(userId)` (in `private-note.js`, also wired into the member profile path in `members.js`) renders a "Private note" section in the same modal for other users only -- it hides itself for the signed-in user's own profile. It loads, saves, and deletes through the owner-scoped API (`PlexiAPI.getPrivateNoteAboutUser` / `savePrivateNoteAboutUser` / `deletePrivateNoteAboutUser` -> `GET/PUT/DELETE /users/{user_id}/note`), shows an empty state when none exists, and keeps the last server-confirmed note displayed when a save/delete fails. The note is never part of the public profile payload.

## Related code

* `plexichat-client/src/js/friends/profile/index.js` — Profile modal implementation
* `plexichat-client/src/js/friends/actions/` — Friend action helpers
* `plexichat-client/src/js/friends/events/index.js` — `formatStatusText` and presence helpers
