/**
 * @fileoverview Message methods - send, edit, delete, polls.
 * @module api/messages
 */

import { request, registerSessionCleanup } from './core.js';

/**
 * Get messages in a channel.
 * @param {string|number} channelId
 * @param {number} [limit=50]
 * @param {string|number} [before]
 * @param {string|number} [after]
 * @returns {Promise<ApiResponse<Message[]>>}
 */
async function getMessages(channelId, limit = 50, before = null, after = null) {
  let url = `/channels/${channelId}/messages?limit=${limit}`;
  if (before) url += `&before=${before}`;
  if (after) url += `&after=${after}`;
  return request("GET", url);
}

/**
 * Send a message.
 * @param {string|number} channelId
 * @param {string} [content]
 * @param {string|number} [replyToId]
 * @param {Array} [attachments]
 * @param {Array} [embeds]
 * @param {Object} [poll]
 * @returns {Promise<ApiResponse<Message>>}
 */
async function sendMessage(
  channelId,
  content,
  replyToId = null,
  attachments = null,
  embeds = null,
  poll = null,
) {
  const data = {};
  if (content) data.content = content;
  if (replyToId) data.reply_to_id = replyToId;
  if (attachments) data.attachments = attachments;
  if (embeds) data.embeds = embeds;
  if (poll) data.poll = poll;
  return request("POST", `/channels/${channelId}/messages`, data);
}

/**
 * Edit a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @param {string} content
 * @param {string|number|null} [expectedEditedAt=null] - Optimistic-concurrency
 *   token: the edited_at (or created_at fallback) of the message as the
 *   caller rendered it. The server rejects with 409 EDIT_CONFLICT when the
 *   message changed underneath us.
 * @returns {Promise<ApiResponse<Message>>}
 */
async function editMessage(channelId, messageId, content, expectedEditedAt = null) {
  const payload = { content };
  if (expectedEditedAt !== null && expectedEditedAt !== undefined) {
    payload.expected_edited_at = expectedEditedAt;
  }
  return request(
    "PATCH",
    `/channels/${channelId}/messages/${messageId}`,
    payload,
  );
}

/**
 * Delete a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteMessage(channelId, messageId) {
  return request(
    "DELETE",
    `/channels/${String(channelId)}/messages/${String(messageId)}`,
  );
}

/**
 * Vote on a poll (first vote).
 * @param {string|number} pollId
 * @param {Array<string|number>} optionIds
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function voteOnPoll(pollId, optionIds) {
  return request("POST", `/polls/${pollId}/vote`, {
    option_ids: optionIds,
  });
}

/**
 * Change an existing vote on a poll (replaces previous selection).
 * @param {string|number} pollId
 * @param {Array<string|number>} optionIds
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function changeVoteOnPoll(pollId, optionIds) {
  return request("PUT", `/polls/${pollId}/vote`, {
    option_ids: optionIds,
  });
}

/**
 * Get poll results.
 * @param {string|number} pollId
 * @returns {Promise<ApiResponse<Poll>>}
 */
async function getPollResults(pollId) {
  return request("GET", `/polls/${pollId}/results`);
}

/**
 * Search messages in a channel.
 * @param {string|number} channelId
 * @param {string} query
 * @param {number} [limit=25]
 * @returns {Promise<ApiResponse<Message[]>>}
 */
async function searchMessages(channelId, query, limit = 25) {
  return request(
    "GET",
    `/channels/${channelId}/messages/search?content=${encodeURIComponent(query)}&limit=${limit}`,
  );
}

/**
 * Get pinned messages in a channel.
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
 * Acknowledge messages (batch).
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
 * Get unread count for a channel.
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
 * Get last read message ID for a channel.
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

export {
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  voteOnPoll,
  changeVoteOnPoll,
  getPollResults,
  searchMessages,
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
  _ackQueue,
  _ackTimeout,
  request,
};