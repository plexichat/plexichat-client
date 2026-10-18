/**
 * @fileoverview Scheduled message methods.
 * @module api/scheduled
 */

import { request } from './core.js';

/**
 * Create a scheduled message.
 * @param {string|number} conversationId
 * @param {string} content
 * @param {number} scheduledAt - epoch milliseconds when to send
 * @returns {Promise<ApiResponse<ScheduledMessage>>}
 */
async function createScheduledMessage(conversationId, content, scheduledAt) {
  return request("POST", "/features/scheduled-messages", {
    conversation_id: conversationId,
    content,
    scheduled_at: scheduledAt,
  });
}

/**
 * List scheduled messages.
 * @param {string|number} [conversationId]
 * @param {string} [status]
 * @param {number} [limit=50]
 * @returns {Promise<ApiResponse<ScheduledMessage[]>>}
 */
async function listScheduledMessages(
  conversationId = null,
  status = null,
  limit = 50,
) {
  let url = `/features/scheduled-messages?limit=${limit}`;
  if (conversationId) url += `&conversation_id=${encodeURIComponent(String(conversationId))}`;
  if (status) url += `&status=${status}`;
  return request("GET", url);
}

/**
 * Cancel a scheduled message.
 * @param {string|number} scheduledId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function cancelScheduledMessage(scheduledId) {
  return request("DELETE", `/features/scheduled-messages/${scheduledId}`);
}

export {
  createScheduledMessage,
  listScheduledMessages,
  cancelScheduledMessage,
  request,
};