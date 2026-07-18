# Friends Module

ES module structure for friend/relationship management.

## Structure

```
src/js/friends/
├── index.js           # Main entry: initFriendModalTabs, loadRelationships, renderFriendsList, loadFriendsList
├── types.js           # Shared JSDoc @typedef definitions
├── qr.js              # QRScanner, generateFriendQRCode
├── lists/
│   ├── index.js       # Re-exports all list functions
│   ├── friends.js     # createFriendItem
│   ├── requests.js    # createFriendRequestItem, createOutgoingRequestItem
│   ├── dms.js         # loadDMChannels
│   ├── blocked.js     # createBlockedItem
│   └── self.js        # createSelfItem
├── notes/
│   ├── index.js       # openPersonalNotes, loadPersonalNotes, getPersonalNotes, savePersonalNotes
│   ├── cloud.js       # loadPersonalNotesFromCloud, sendPersonalNote
│   └── render.js      # createNoteHTML, setupNoteEventHandlers, startEditNote, deleteNote
├── actions/
│   ├── index.js       # Re-exports all action functions
│   ├── requests.js    # sendFriendRequest, accept/decline/cancelFriendRequest
│   ├── friendship.js  # removeFriend
│   ├── blocking.js    # blockUser, unblockUser
│   └── dm.js          # openDM
├── profile/
│   └── index.js       # showUserProfile, loadUserInfo
├── events/
│   └── index.js       # handleRelationshipAdd/Remove, handlePresenceUpdate, updateMemberPresenceInPlace, formatStatusText, updateFriendPresence
└── context-menu.js    # showFriendContextMenu, showReportUserModal, submitUserReport
```

## Usage

```javascript
import {
    initFriendModalTabs,
    loadRelationships,
    loadFriendsList,
    renderFriendsList,
    sendFriendRequest,
    acceptFriendRequest,
    openDM,
    showUserProfile,
    // ... all other exports
} from './friends/index.js';
```

## Window Globals (Backward Compatibility)

The module exports these to `window` for backward compatibility:
- `loadRelationships`
- `loadFriendsList`
- `sendFriendRequest`
- `renderFriendsList`
- `sendPersonalNote`
- `handleRelationshipAdd`
- `handleRelationshipRemove`
- `handlePresenceUpdate`
- `updateFriendPresence`