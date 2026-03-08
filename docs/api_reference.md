# PlexiChat Client API Reference

This document describes the client-side API provided by the `PlexiAPI` object in `static/js/api.js`. This API acts as a wrapper around the PlexiChat Server's REST API.

## Overview

The `PlexiAPI` object provides a high-level, promise-based interface for interacting with the server. It handles:
- Authorization headers automatically
- In-memory and persistent caching
- Request deduplication
- Rate limit tracking
- Version negotiation

## Initialization

### `PlexiAPI.init(apiUrl, token)`
Initializes the API client with the server URL and an optional authentication token.

## Authentication

### API Access Token Header

Some servers may require an additional API access token header (`X-API-Access-Token`) for authenticated API requests.

The client stores this token in `sessionStorage` under `plexichat_api_access_token` and sends it automatically when present.

Legacy values are migrated out of `localStorage` on first use.

To update it, set `sessionStorage.setItem('plexichat_api_access_token', '<token>')` (or remove it to disable).

You can detect whether the server currently requires it by calling `GET /capabilities` and checking `access_token_required`.

### `PlexiAPI.register(username, email, password)`
Registers a new user account.

### `PlexiAPI.login(username, password)`
Authenticates a user and returns a session token.

### `PlexiAPI.logout()`
Revokes the current session and clears local storage.

### `PlexiAPI.refreshToken()`
Refreshes and extends the current session token.

### `PlexiAPI.verify2FA(challengeToken, code)`
Completes a 2FA challenge using a TOTP or backup code.

## User Management

### `PlexiAPI.getMe(useCache = true)`
Gets the profile of the current authenticated user.

### `PlexiAPI.updateMe(data)`
Updates the current user's profile fields.

### `PlexiAPI.getUser(userId)`
Gets public profile information for a specific user.

### `PlexiAPI.getUsersBatch(userIds)`
Efficiently fetches multiple user profiles in parallel with caching.

### `PlexiAPI.updatePresence(status, customStatus, customEmoji)`
Updates the user's online status and custom status message.

## Servers & Channels

### `PlexiAPI.getServers()`
Gets a list of all servers the user is a member of.

### `PlexiAPI.createServer(name, description, iconUrl)`
Creates a new server.

### `PlexiAPI.getServerChannels(serverId)`
Gets all channels within a specific server.

### `PlexiAPI.createChannel(serverId, data)`
Creates a new channel in a server.

## Messaging

### `PlexiAPI.getMessages(channel_id, limit, before, after)`
Fetches message history for a channel with pagination support.

### `PlexiAPI.sendMessage(channelId, content, replyToId, attachments, embeds)`
Sends a new message to a channel.

### `PlexiAPI.editMessage(channelId, messageId, content)`
Edits an existing message (author only).

### `PlexiAPI.deleteMessage(channelId, messageId)`
Deletes a message.

### `PlexiAPI.acknowledgeMessages(channelId, messageId)`
Marks messages as read up to a certain point.

## Reactions

### `PlexiAPI.addReaction(channelId, messageId, emoji)`
Adds an emoji reaction to a message.

### `PlexiAPI.removeReaction(channelId, messageId, emoji)`
Removes your reaction from a message.

## File Uploads

### `PlexiAPI.uploadAvatar(file)`
Uploads a new profile picture.

### `PlexiAPI.uploadAttachment(channelId, file)`
Uploads a file attachment to a specific channel.

### `PlexiAPI.smartUpload(file, onProgress)`
Handles large files by automatically switching to chunked upload mode.

## Relationships

### `PlexiAPI.getRelationships()`
Gets the current user's friends and blocked users.

### `PlexiAPI.sendFriendRequest(userId, message)`
Sends a friend request to another user.

### `PlexiAPI.acceptFriendRequest(userId)`
Accepts a pending friend request.

## Caching

The API uses a sophisticated caching system to reduce latency:
- **In-memory cache**: Stores GET request results.
- **Persistent cache**: Stores stable data (features, settings) in `localStorage`.
- **Cache Invalidation**: Automatically clears relevant cache entries when performing POST/PATCH/DELETE operations.

### `PlexiAPI.invalidateCache(pattern)`
Manually clears cache entries matching a specific endpoint pattern.
