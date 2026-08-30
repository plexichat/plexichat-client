# Features CSS module

Use this module for feature-specific views. You import it after `layout/` in `src/css/entry-main.css:24`. You build on `base/` and `components/` and do not duplicate their tokens.

## Files

| File | What you style |
|------|----------------|
| `artifact-editor.css` | Artifact code editor host. |
| `artifacts.css` | Artifact list and cards. |
| `bookmarks.css` | Saved messages and folders. |
| `channels.css` | Channel items, categories, and add-channel button. |
| `friends.css` | Friend items, requests, and presence. |
| `members.css` | Member sidebar, avatars, and role groups. |
| `messages.css` | Message list, header, content, actions, reactions, and attachments. |
| `plexiscribe.css` | PlexiScribe editor surface. |
| `plexiscript.css` | PlexiScript editor surface. |
| `profile.css` | Profile cards and fields. |
| `servers.css` | Server items, icons, and dividers. |
| `settings.css` | Settings layout, nav, cards, 2FA, and sessions. |
| `suite-workspace-fixes.css` | Fixes for the suite workspace layout (not imported in `entry-main.css`). |
| `voice.css` | Voice panel, participants, controls, and video. |
| `whiteboard.css` | Whiteboard canvas and tools. |

You find all 15 feature files in `src/css/features/`. `src/css/entry-main.css` imports 14 of them at lines 24–37; `suite-workspace-fixes.css` exists as a standalone fix file and you import it only where needed.

## Messages

You style these parts in `src/css/features/messages.css`:

*   Message container and list (`.messages-list`, `.message`).
*   Author, timestamp, and edited label.
*   Text, replies, code blocks, and markdown.
*   Images, videos, files, audio, and polls.
*   Reactions and reaction picker.
*   Typing indicator and edit mode.
*   Read receipts (`.status-icon.read`) and `.readers-modal`.

## Channels and servers

*   Use `src/css/features/channels.css` for text and voice channel rows and categories.
*   Use `src/css/features/servers.css` for the server bar, icons, and divider.

Use `channel_type` for the channel kind. Do not use `type` for channels — the backend field is `channel_type` (`servers.py:85` uses the same convention).

## Members and friends

*   Group members by role in `src/css/features/members.css`.
*   Show presence dots with `src/css/components/avatars.css` (`.presence-dot.online`).
*   Show friend actions and request rows in `src/css/features/friends.css`.

## Voice

You style mute, deafen, video, and screen share in `src/css/features/voice.css`. You style speaking indicators with `box-shadow` on the avatar. The backend targets `aiortc` for WebRTC (`config_defaults.py:399`).

## Settings and artifacts

*   Style the sidebar and main area in `src/css/features/settings.css`. The file includes bulk-action styles for settings cards.
*   Keep suite styles separate — `artifacts.css`, `plexiscribe.css`, `plexiscript.css`, and `whiteboard.css` only target artifact workspaces, not chat.

## Best practices

*   Use `var(--bg-*)` and `var(--text-*)` for colors. Use `var(--space-*)` for padding and gap.
*   Keep one feature per file. Do not add cross-feature selectors.
*   Test on mobile and desktop. Verify message grouping, compact mode, and `hide-timestamps` behavior.
