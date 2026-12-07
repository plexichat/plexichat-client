/**
 * @fileoverview Channel methods.
 * @module api/channels
 */

import { request, registerSessionCleanup } from './core.js';

/**
 * ACK coalescing state. A plain debounce that resets on every call can be
 * starved forever by a caller that acknowledges faster than the debounce
 * window (a busy server pushing many channels, or a hostile page script).
 * `_ackWaiters` then grows without bound and every promise hangs. Bound it the
 * same way the settings queue is bounded: a max-wait timer that flushes even
 * under continuous input, plus a hard batch cap that forces an immediate
 * flush. The queue uses a null prototype so a server-supplied channel id can
 * never reparent it through `__proto__`/`constructor`/`prototype`.
 */
const ACK_DEBOUNCE_MS = 500;
const ACK_MAX_WAIT_MS = 2000;
const ACK_MAX_BATCH = 256;
const UNSAFE_QUEUE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** @type {Object<string, string>} */
let _ackQueue = Object.create(null);
let _ackWaiters = [];

/** @type {number|null} */
let _ackTimeout = null;
/** @type {number} */
let _ackFirstQueuedAt = 0;

function _flushAckQueue() {
  if (!_ackTimeout && Object.keys(_ackQueue).length === 0) return;
  if (_ackTimeout) {
    clearTimeout(_ackTimeout);
    _ackTimeout = null;
  }
  _ackFirstQueuedAt = 0;
  const batch = Object.assign(Object.create(null), _ackQueue);
  _ackQueue = Object.create(null);
  const waiters = _ackWaiters;
  _ackWaiters = [];
  (async () => {
    try {
      const result = await request("POST", "/channels/ack/bulk", batch);
      waiters.forEach(({ resolve: resolveWaiter }) => resolveWaiter(result));
    } catch (err) {
      waiters.forEach(({ reject: rejectWaiter }) => rejectWaiter(err));
    }
  })();
}

function _scheduleAckFlush() {
  if (_ackTimeout) clearTimeout(_ackTimeout);
  const elapsed = _ackFirstQueuedAt ? Date.now() - _ackFirstQueuedAt : 0;
  // Continuous acks must not postpone the flush indefinitely.
  _ackTimeout = setTimeout(_flushAckQueue, elapsed >= ACK_MAX_WAIT_MS ? 0 : ACK_DEBOUNCE_MS);
}

function clearAcknowledgementQueue() {
  if (_ackTimeout) clearTimeout(_ackTimeout);
  _ackTimeout = null;
  _ackFirstQueuedAt = 0;
  _ackQueue = Object.create(null);
  const waiters = _ackWaiters;
  _ackWaiters = [];
  waiters.forEach(({ resolve }) => resolve({ error: { code: 0, message: "Session ended" } }));
}

registerSessionCleanup(clearAcknowledgementQueue);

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
 * List ratchet intervals for a channel, newest first. Used by the
 * client ratchet to resolve an envelope whose interval is no longer
 * active. Resolves to an array (empty on error) so callers can iterate
 * without null checks.
 * @param {string|number} channelId
 * @returns {Promise<Array<Object>>}
 */
async function getChannelIntervals(channelId) {
  const result = await request("GET", `/channels/${channelId}/ratchet/intervals`);
  if (result && Array.isArray(result.intervals)) return result.intervals;
  return [];
}

/**
 * Get a channel's recent topic changes, newest first.
 * @param {string|number} channelId
 * @param {number} [limit=20] - Clamped server-side to 1..20
 * @returns {Promise<ApiResponse<Array<Object>>>}
 */
async function getChannelTopicHistory(channelId, limit = 20) {
  const safeLimit = Number.isFinite(Number(limit)) ? Number(limit) : 20;
  return request("GET", `/channels/${channelId}/topic-history?limit=${encodeURIComponent(String(safeLimit))}`);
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
    let key;
    try {
      key = String(channelId);
    } catch {
      reject(new Error("Unsafe channel id"));
      return;
    }
    if (!key || UNSAFE_QUEUE_KEYS.has(key)) {
      reject(new Error("Unsafe channel id"));
      return;
    }
    _ackWaiters.push({ resolve, reject });
    _ackQueue[key] = messageId;
    if (!_ackFirstQueuedAt) _ackFirstQueuedAt = Date.now();
    _scheduleAckFlush();
    // A burst larger than the cap flushes now instead of pinning every waiter.
    if (_ackWaiters.length >= ACK_MAX_BATCH || Object.keys(_ackQueue).length >= ACK_MAX_BATCH) {
      _flushAckQueue();
    }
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
  getChannelIntervals,
  getChannelTopicHistory,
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