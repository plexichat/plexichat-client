/**
 * @fileoverview Channel shortcut ("bookmark a channel") methods.
 * @module api/channel-bookmarks
 */

import { request } from './core.js';

/**
 * Bookmark a channel.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<ChannelBookmark>>}
 */
async function addChannelBookmark(channelId) {
  return request('POST', '/features/channel-bookmarks', { channel_id: channelId });
}

/**
 * Remove a channel shortcut.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{success: boolean, removed: boolean}>>}
 */
async function removeChannelBookmark(channelId) {
  return request(
    'DELETE',
    `/features/channel-bookmarks/${encodeURIComponent(String(channelId))}`,
  );
}

/**
 * List the current user's channel shortcuts, in stored order.
 * @returns {Promise<ApiResponse<{bookmarks: ChannelBookmark[], max: number}>>}
 */
async function listChannelBookmarks() {
  return request('GET', '/features/channel-bookmarks');
}

export {
  addChannelBookmark,
  removeChannelBookmark,
  listChannelBookmarks,
};
