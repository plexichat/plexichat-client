/**
 * @fileoverview Bot and Application management methods.
 * @module api/bots
 */

import { request } from './core.js';

/**
 * Get approved bots for a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<BotApplication[]>>}
 */
async function getApprovedBots(serverId) {
  return request("GET", `/bots/servers/${serverId}/approved`);
}

/**
 * Approve a bot for a server.
 * @param {string|number} serverId
 * @param {string|number} applicationId
 * @param {string} [permissions="0"]
 * @param {string} [botName]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function approveBot(serverId, applicationId, permissions = "0", botName = null) {
  const data = { application_id: applicationId, permissions };
  if (botName) data.bot_name = botName;
  return request("POST", `/bots/servers/${serverId}/approve`, data);
}

/**
 * Remove an approved bot from a server.
 * @param {string|number} serverId
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function removeApprovedBot(serverId, applicationId) {
  return request("DELETE", `/bots/servers/${serverId}/approved/${applicationId}`);
}

/**
 * Get bot requests for a server.
 * @param {string|number} serverId
 * @param {string} [statusFilter]
 * @returns {Promise<ApiResponse<BotRequest[]>>}
 */
async function getBotRequests(serverId, statusFilter = null) {
  let url = `/bots/servers/${serverId}/requests`;
  if (statusFilter) url += `?status_filter=${statusFilter}`;
  return request("GET", url);
}

/**
 * Request a bot for a server.
 * @param {string|number} serverId
 * @param {string|number} applicationId
 * @param {string} [reason]
 * @returns {Promise<ApiResponse<BotRequest>>}
 */
async function requestBot(serverId, applicationId, reason = null) {
  const data = { application_id: applicationId };
  if (reason) data.reason = reason;
  return request("POST", `/bots/servers/${serverId}/request`, data);
}

/**
 * Review a bot request.
 * @param {string|number} serverId
 * @param {string|number} requestId
 * @param {boolean} approve
 * @param {string} [reviewReason]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function reviewBotRequest(serverId, requestId, approve, reviewReason = null) {
  const data = { approve };
  if (reviewReason) data.review_reason = reviewReason;
  return request("PUT", `/bots/servers/${serverId}/requests/${requestId}`, data);
}

/**
 * Get bot profile by application ID.
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<BotApplication>>}
 */
async function getBotProfile(applicationId) {
  return request("GET", `/bots/profiles/${applicationId}`);
}

/**
 * Update bot profile.
 * @param {string|number} applicationId
 * @param {Object} data
 * @returns {Promise<ApiResponse<BotApplication>>}
 */
async function updateBotProfile(applicationId, data) {
  return request("PUT", `/bots/profiles/${applicationId}`, data);
}

/**
 * Get bot directory.
 * @param {string|number} [serverId]
 * @param {string} [query]
 * @param {string} [tag]
 * @param {number} [limit=50]
 * @param {number} [offset=0]
 * @returns {Promise<ApiResponse<{items: BotApplication[], total: number, has_more: boolean}>>}
 */
async function getBotDirectory(serverId = null, query = null, tag = null, limit = 50, offset = 0) {
  let url = `/bots/directory?limit=${limit}&offset=${offset}`;
  if (serverId) url += `&server_id=${encodeURIComponent(String(serverId))}`;
  if (query) url += `&q=${encodeURIComponent(query)}`;
  if (tag) url += `&tag=${encodeURIComponent(tag)}`;
  return request("GET", url);
}

/**
 * Get authorized apps for current user.
 * @returns {Promise<ApiResponse<AuthorizedApp[]>>}
 */
async function getAuthorizedApps() {
  return request("GET", "/bots/authorized-apps");
}

/**
 * Revoke an authorized app.
 * @param {string|number} tokenId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function revokeAuthorizedApp(tokenId) {
  return request("DELETE", `/bots/authorized-apps/${tokenId}`);
}

/**
 * Disable a bot.
 * @param {string|number} botId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function disableBot(botId) {
  return request("POST", `/bots/${botId}/disable`);
}

/**
 * Enable a bot.
 * @param {string|number} botId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function enableBot(botId) {
  return request("POST", `/bots/${botId}/enable`);
}

/**
 * Get current user's applications.
 * @returns {Promise<ApiResponse<BotApplication[]>>}
 */
async function getMyApplications() {
  return request("GET", "/applications");
}

/**
 * Create a new application.
 * @param {Object} data
 * @returns {Promise<ApiResponse<BotApplication>>}
 */
async function createApplication(data) {
  return request("POST", "/applications", data);
}

/**
 * Update an application.
 * @param {string|number} applicationId
 * @param {Object} data
 * @returns {Promise<ApiResponse<BotApplication>>}
 */
async function updateApplication(applicationId, data) {
  return request("PUT", `/applications/${applicationId}`, data);
}

/**
 * Delete an application.
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteApplication(applicationId) {
  return request("DELETE", `/applications/${applicationId}`);
}

/**
 * Get an application by ID.
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<BotApplication>>}
 */
async function getApplication(applicationId) {
  return request("GET", `/applications/${applicationId}`);
}

/**
 * Get bot token for an application.
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<{token: string}>>}
 */
async function getBotToken(applicationId) {
  return request("POST", `/applications/${applicationId}/bot`);
}

/**
 * Regenerate bot token.
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<{token: string}>>}
 */
async function regenerateBotToken(applicationId) {
  return request("POST", `/applications/${applicationId}/regenerate-secret`);
}

/**
 * Regenerate client secret.
 * @param {string|number} applicationId
 * @returns {Promise<ApiResponse<{secret: string}>>}
 */
async function regenerateClientSecret(applicationId) {
  return request("POST", `/applications/${applicationId}/regenerate-secret`);
}

/**
 * Respond to an interaction.
 * @param {string} interactionToken
 * @param {Object} data
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function respondToInteraction(interactionToken, data) {
  return request("POST", `/applications/interactions/${interactionToken}/callback`, data);
}

export {
  getApprovedBots,
  approveBot,
  removeApprovedBot,
  getBotRequests,
  requestBot,
  reviewBotRequest,
  getBotProfile,
  updateBotProfile,
  getBotDirectory,
  getAuthorizedApps,
  revokeAuthorizedApp,
  disableBot,
  enableBot,
  getMyApplications,
  createApplication,
  updateApplication,
  deleteApplication,
  getApplication,
  getBotToken,
  regenerateBotToken,
  regenerateClientSecret,
  respondToInteraction,
  request,
};