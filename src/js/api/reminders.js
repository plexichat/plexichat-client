/**
 * @fileoverview Message reminder methods.
 * @module api/reminders
 */

import { request } from './core.js';

/**
 * Create a reminder for a message.
 * @param {string|number} messageId
 * @param {{preset?: string, dueAt?: string}} [due] - preset choice and/or explicit ISO due instant
 * @returns {Promise<ApiResponse<Reminder>>}
 */
async function createReminder(messageId, due = {}) {
  const data = { message_id: messageId };
  if (due.preset) data.preset = due.preset;
  if (due.dueAt) data.due_at = due.dueAt;
  return request("POST", "/features/reminders", data);
}

/**
 * List the signed-in user's reminders.
 * @param {number} [limit=50]
 * @returns {Promise<ApiResponse<Reminder[]>>}
 */
async function listReminders(limit = 50) {
  return request("GET", `/features/reminders?limit=${limit}`);
}

/**
 * Dismiss one of the signed-in user's reminders.
 * @param {string|number} reminderId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function dismissReminder(reminderId) {
  return request("DELETE", `/features/reminders/${reminderId}`);
}

export {
  createReminder,
  listReminders,
  dismissReminder,
  request,
};
