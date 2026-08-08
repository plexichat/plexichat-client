/**
 * @fileoverview Enhanced report methods.
 * @module api/reports
 */

import { request } from './core.js';

/**
 * Submit an enhanced report.
 * @param {Object} data
 * @returns {Promise<ApiResponse<Report>>}
 */
async function submitEnhancedReport(data) {
  return request("POST", "/features/reports/enhanced", data);
}

/**
 * Update report status.
 * @param {string|number} reportId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Report>>}
 */
async function updateReportStatus(reportId, data) {
  return request("PATCH", `/features/reports/${reportId}/status`, data);
}

/**
 * Get report details.
 * @param {string|number} reportId
 * @returns {Promise<ApiResponse<Report>>}
 */
async function getReportDetails(reportId) {
  return request("GET", `/features/reports/${reportId}`);
}

/**
 * Report a message.
 * @param {string|number} messageId
 * @param {string|number} channelId
 * @param {string} reason
 * @param {string} [category="other"]
 * @param {Object} [details]
 * @param {string|number} [serverId]
 * @returns {Promise<ApiResponse<Report>>}
 */
async function reportMessage(
  messageId,
  channelId,
  reason,
  category = "other",
  details = null,
  serverId = null,
) {
  const data = {
    message_id: String(messageId),
    channel_id: String(channelId),
    reason,
    category,
    details,
    server_id: serverId ? String(serverId) : null,
  };
  return request("POST", "/reports/messages", data);
}

/**
 * Report a user.
 * @param {string|number} userId
 * @param {string} reason
 * @param {string} [category="other"]
 * @param {Object} [details]
 * @param {Array<string|number>} [evidenceMessageIds]
 * @returns {Promise<ApiResponse<Report>>}
 */
async function reportUser(
  userId,
  reason,
  category = "other",
  details = null,
  evidenceMessageIds = null,
) {
  const data = {
    user_id: String(userId),
    reason,
    category,
    details,
    evidence_message_ids: evidenceMessageIds
      ? evidenceMessageIds.map(String)
      : null,
  };
  return request("POST", "/reports/users", data);
}

export {
  submitEnhancedReport,
  updateReportStatus,
  getReportDetails,
  reportMessage,
  reportUser,
  request,
};