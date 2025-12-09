# Features CSS Module

This directory contains styles for specific feature areas of PlexiChat.

## Files

### messages.css
Message display styles:
- Message list container
- Individual message items
- Message header (author, timestamp)
- Message content and text
- Message actions (edit, delete, react, reply)
- Reply references
- Attachments (images, videos, files, audio)
- Reactions
- Typing indicator
- Edit mode indicator

### channels.css
Channel list styles:
- Channel items (text and voice)
- Channel categories
- Add channel button
- Active/hover states
- Voice channel connected state

### servers.css
Server list styles:
- Server items
- Server icons
- Add server button
- Server divider
- Active/hover states

### members.css
Member list sidebar styles:
- Member items
- Member avatars with status
- Role groupings
- Owner/admin badges

### friends.css
Friends list and DM styles:
- Friend items
- Friend request items
- Friend actions (accept/decline)
- Personal notes
- Presence indicators

### voice.css
Voice channel UI styles:
- Voice panel
- Voice participants
- Voice controls (mute, deafen, video, screen share)
- Video containers
- Speaking indicators

### settings.css
Settings page styles:
- Settings layout (sidebar + main)
- Settings navigation
- Settings sections
- Settings cards
- Form elements specific to settings
- 2FA setup
- Session management
- Server settings modal

## Usage

Feature styles are imported after components in `main.css`. They build upon component styles and use layout containers.

## Organization

Each feature file is self-contained and includes all styles needed for that feature area. This makes it easy to find and modify styles for specific functionality.
