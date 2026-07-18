/**
 * @fileoverview Channel methods.
 * @module api/channels
 */

import { request } from './core.js';

/** @type {Object<string, string>} */
let _ackQueue = {};

/** @type {number|null} */
let _ackTimeout = null;

/**
 * Get a channel by ID.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<Channel>>}
 */
async function getChannel(channelId) {
  return request("GET", `/channels/${channelId}`);
}

/**
 * Update a channel.
 * @param {string|number} channelId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Channel>>}
 */
async function updateChannel(channelId, data) {
  return request("PATCH", `/channels/${channelId}`, data);
}

/**
 * Delete a channel.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteChannel(channelId) {
  return request("DELETE", `/channels/${channelId}`);
}

/**
 * Get channel ratchet (encryption key info).
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{ratchet_key: string, ratchet_version: number}>>}
 */
async function getChannelRatchet(channelId) {
  return request("GET", `/channels/${channelId}/ratchet`);
}

/**
 * Get channel webhooks.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<Webhook[]>>}
 */
async function getChannelWebhooks(channelId) {
  return request("GET", `/channels/${channelId}/webhooks`);
}

/**
 * Trigger typing indicator.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function triggerTyping(channelId) {
  return request("POST", `/channels/${channelId}/typing`);
}

/**
 * Get pinned messages.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<Message[]>>}
 */
async function getPinnedMessages(channelId) {
  return request("GET", `/channels/${channelId}/pins`);
}

/**
 * Pin a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function pinMessage(channelId, messageId) {
  return request("PUT", `/channels/${channelId}/pins/${messageId}`);
}

/**
 * Unpin a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function unpinMessage(channelId, messageId) {
  return request("DELETE", `/channels/${channelId}/pins/${messageId}`);
}

/**
 * Get channel unread count.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{count: number}>>}
 */
async function getChannelUnreadCount(channelId) {
  return request("GET", `/channels/${channelId}/messages/unread`);
}

/**
 * Get last read message ID for channel.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{last_read_id: string|number}>>}
 */
async function getLastRead(channelId) {
  return request("GET", `/channels/${channelId}/messages/last-read`);
}

/**
 * Mark channel as unread from a message.
 * @param {string|number} channelId
 * @param {string|number} [messageId]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function markUnread(channelId, messageId = null) {
  return request("POST", `/channels/${channelId}/messages/mark-unread`, messageId ? { message_id: messageId } : {});
}

/**
 * Create a channel in a server.
 * @param {string|number} serverId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Channel>>}
 */
async function createChannel(serverId, data) {
  return request("POST", `/servers/${serverId}/channels`, data);
}

/**
 * Acknowledge messages (batch).
 * @param {string|number} channelId
 * @param {string|number} [messageId]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function acknowledgeMessages(channelId, messageId = null) {
  return new Promise((resolve, reject) => {
    _ackQueue[channelId] = messageId;

    if (_ackTimeout) {
      clearTimeout(_ackTimeout);
    }

    _ackTimeout = setTimeout(async () => {
      const batch = { ..._ackQueue };
      _ackQueue = {};
      _ackTimeout = null;

      try {
        const result = await request(
          "POST",
          "/channels/ack/bulk",
          batch,
        );
        resolve(result);
      } catch (err) {
        reject(err);
      }
    }, 500);
  });
}

/**
 * Mark all messages in a server as read.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function markAllServerRead(serverId) {
  return request("POST", `/servers/${serverId}/messages/read-all`);
}

export {
  getChannel,
  updateChannel,
  deleteChannel,
  getChannelRatchet,
  getChannelWebhooks,
  triggerTyping,
  getPinnedMessages,
  pinMessage,
  unpinMessage,
  getChannelUnreadCount,
  getLastRead,
  markUnread,
  createChannel,
  acknowledgeMessages,
  markAllServerRead,
};