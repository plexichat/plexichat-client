/**
 * @fileoverview Transcript/Export methods.
 * @module api/transcripts
 */

import { request } from './core.js';

/**
 * Request a transcript export for a channel.
 * @param {string|number} channelId
 * @param {Object} params
 * @param {number} [params.limit=10000]
 * @param {string|number} [params.before]
 * @param {string|number} [params.after]
 * @returns {Promise<ApiResponse<{export_id: string}>>}
 */
async function requestTranscriptExport(channelId, params) {
  return request("POST", `/channels/${channelId}/messages/export`, params, true, 0, 120000);
}

/**
 * Get export status.
 * @param {string|number} channelId
 * @param {string|number} exportId
 * @returns {Promise<ApiResponse<{status: string, progress: number, url: string}>>}
 */
async function getExportStatus(channelId, exportId) {
  return request("GET", `/channels/${channelId}/messages/export/${exportId}`);
}

export {
  requestTranscriptExport,
  getExportStatus,
  request,
};