/**
 * @fileoverview Webhook methods.
 * @module api/webhooks
 */

import { request } from './core.js';

/**
 * Create a webhook.
 * @param {string|number} channelId
 * @param {string} name
 * @param {string} [avatarUrl]
 * @returns {Promise<ApiResponse<Webhook>>}
 */
async function createWebhook(channelId, name, avatarUrl = null) {
  const data = { channel_id: channelId, name };
  if (avatarUrl) data.avatar_url = avatarUrl;
  return request("POST", "/webhooks", data);
}

/**
 * Get a webhook by ID.
 * @param {string|number} webhookId
 * @returns {Promise<ApiResponse<Webhook>>}
 */
async function getWebhook(webhookId) {
  return request("GET", `/webhooks/${webhookId}`);
}

/**
 * Delete a webhook.
 * @param {string|number} webhookId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteWebhook(webhookId) {
  return request("DELETE", `/webhooks/${webhookId}`);
}

/**
 * Update a webhook.
 * @param {string|number} webhookId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Webhook>>}
 */
async function updateWebhook(webhookId, data = {}) {
  return request("PATCH", `/webhooks/${webhookId}`, data);
}

/**
 * Regenerate webhook token.
 * @param {string|number} webhookId
 * @returns {Promise<ApiResponse<{token: string}>>}
 */
async function regenerateWebhookToken(webhookId) {
  return request("POST", `/webhooks/${webhookId}/regenerate-token`);
}

/**
 * Execute a webhook.
 * @param {string|number} webhookId
 * @param {string} token
 * @param {string} content
 * @param {Object} [options={}]
 * @param {string} [options.username]
 * @param {string} [options.avatarUrl]
 * @param {Object[]} [options.embeds]
 * @param {string|number} [options.threadId]
 * @param {boolean} [options.wait=false]
 * @returns {Promise<ApiResponse<Message|{success: boolean}>>}
 */
async function executeWebhook(webhookId, token, content, options = {}) {
  const data = { content };
  if (options.username) data.username = options.username;
  if (options.avatarUrl) data.avatar_url = options.avatarUrl;
  if (options.embeds) data.embeds = options.embeds;
  if (options.threadId) data.thread_id = options.threadId;

  const wait = options.wait ? "?wait=true" : "";

  const headers = { "Content-Type": "application/json" };
  try {
    const response = await fetch(
      `${baseUrl}/webhooks/${webhookId}/${token}${wait}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(data),
      },
    );
    if (response.status === 204) return { success: true };
    return await response.json();
  } catch (error) {
    return { error: { code: 0, message: error.message } };
  }
}

/**
 * Get webhooks for a channel.
 * @param {string|number} channelId
 * @returns {Promise<ApiResponse<Webhook[]>>}
 */
async function getChannelWebhooks(channelId) {
  return request("GET", `/channels/${channelId}/webhooks`);
}

/**
 * Get webhooks for a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Webhook[]>>}
 */
async function getServerWebhooks(serverId) {
  return request("GET", `/servers/${serverId}/webhooks`);
}

const baseUrl = null;

export {
  createWebhook,
  getWebhook,
  deleteWebhook,
  updateWebhook,
  regenerateWebhookToken,
  executeWebhook,
  getChannelWebhooks,
  getServerWebhooks,
  request,
};