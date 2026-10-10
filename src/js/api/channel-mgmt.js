/**
 * @fileoverview Channel management - create, pins, typing, ACK, unread, last read.
 * @module api/channel-mgmt
 */

import { request, registerSessionCleanup } from './core.js';

let _ackQueue = {};
let _ackWaiters = [];
let _ackTimeout = null;

function clearAcknowledgementQueue() {
  if (_ackTimeout) clearTimeout(_ackTimeout);
  _ackTimeout = null;
  _ackQueue = {};
  const waiters = _ackWaiters;
  _ackWaiters = [];
  waiters.forEach(({ resolve }) => resolve({ error: { code: 0, message: "Session ended" } }));
}

registerSessionCleanup(clearAcknowledgementQueue);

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
 * Trigger typing indicator.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function triggerTyping(channelId) {
  return request("POST", `/channels/${channelId}/typing`);
}

/**
 * Acknowledge messages (batched).
 * @param {string|number} channelId
 * @param {string|number} [messageId]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function acknowledgeMessages(channelId, messageId = null) {
  return new Promise((resolve, reject) => {
    _ackWaiters.push({ resolve, reject });
    _ackQueue[channelId] = messageId;

    if (_ackTimeout) {
      clearTimeout(_ackTimeout);
    }

    _ackTimeout = setTimeout(async () => {
      const batch = { ..._ackQueue };
      _ackQueue = {};
      _ackTimeout = null;
      const waiters = _ackWaiters;
      _ackWaiters = [];

      try {
        const result = await request(
          "POST",
          "/channels/ack/bulk",
          batch,
        );
        waiters.forEach(({ resolve: resolveWaiter }) => resolveWaiter(result));
      } catch (err) {
        waiters.forEach(({ reject: rejectWaiter }) => rejectWaiter(err));
      }
    }, 500);
  });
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
 * Get all unread counts.
 * @returns {Promise<ApiResponse<Object<string|number, number>>>}
 */
async function getAllUnreadCounts() {
  return request("GET", "/users/@me/unread");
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
 * Mark all messages in a server as read.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function markAllServerRead(serverId) {
  return request("POST", `/servers/${serverId}/messages/read-all`);
}

/**
 * Get channel slowmode.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<{channel_id: string|number, slowmode_seconds: number}>>}
 */
async function getChannelSlowmode(channelId) {
  return request("GET", `/features/channels/${channelId}/slowmode`);
}

/**
 * Set channel slowmode.
 * @param {string|number} channelId
 * @param {number} intervalSeconds 0 to disable
 * @returns {Promise<ApiResponse<{success: boolean, channel_id: string|number, slowmode_seconds: number}>>}
 */
async function setChannelSlowmode(channelId, intervalSeconds = 0) {
  const seconds = Math.max(0, Math.floor(Number(intervalSeconds) || 0));
  return request("PUT", `/features/channels/${channelId}/slowmode`, {
    interval_ms: seconds * 1000,
  });
}

export {
  createChannel,
  getPinnedMessages,
  pinMessage,
  unpinMessage,
  triggerTyping,
  acknowledgeMessages,
  getChannelUnreadCount,
  getAllUnreadCounts,
  getLastRead,
  markUnread,
  markAllServerRead,
  getChannelSlowmode,
  setChannelSlowmode,
  _ackQueue,
  _ackTimeout,
  request,
};