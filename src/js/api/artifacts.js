/**
 * @fileoverview Artifact methods.
 * @module api/artifacts
 */

import { request } from './core.js';

/**
 * List artifacts with filters.
 * @param {Object} [filters={}]
 * @param {string|number} [filters.conversation_id]
 * @param {string|number} [filters.channel_id]
 * @param {string|number} [filters.server_id]
 * @param {string|number} [filters.author_id]
 * @param {string} [filters.artifact_type]
 * @param {string} [filters.status]
 * @param {boolean} [filters.recorded]
 * @param {boolean} [filters.has_transcript]
 * @param {string} [filters.search]
 * @param {string} [filters.sort_by]
 * @param {string} [filters.sort_order]
 * @param {number} [filters.limit]
 * @param {number} [filters.offset]
 * @returns {Promise<ApiResponse<{items: Artifact[], total: number, has_more: boolean}>>}
 */
async function getArtifacts(filters = {}) {
  const params = new URLSearchParams();
  const map = {
    conversation_id: "conversation_id",
    channel_id: "channel_id",
    server_id: "server_id",
    author_id: "author_id",
    artifact_type: "artifact_type",
    status: "status",
    recorded: "recorded",
    has_transcript: "has_transcript",
    search: "search",
    sort_by: "sort_by",
    sort_order: "sort_order",
    limit: "limit",
    offset: "offset",
  };
  Object.keys(map).forEach((key) => {
    const value = filters[key];
    if (value === undefined || value === null || value === "") return;
    if (typeof value === "boolean") {
      params.set(map[key], value ? "true" : "false");
    } else {
      params.set(map[key], String(value));
    }
  });
  const query = params.toString();
  return request(
    "GET",
    "/artifacts" + (query ? "?" + query : ""),
    null,
    false,
  );
}

/**
 * Get a single artifact.
 * @param {string|number} id
 * @returns {Promise<ApiResponse<Artifact>>}
 */
async function getArtifact(id) {
  if (id === undefined || id === null || id === "") {
    return { error: { code: 400, message: "Artifact id is required" } };
  }
  return request("GET", `/artifacts/${id}`, null, false);
}

/**
 * Create an artifact.
 * @param {Object} [body={}]
 * @returns {Promise<ApiResponse<Artifact>>}
 */
async function createArtifact(body = {}) {
  if (!body || typeof body !== "object") {
    return { error: { code: 400, message: "Request body is required" } };
  }
  return request("POST", "/artifacts", body, false);
}

/**
 * Update an artifact.
 * @param {string|number} id
 * @param {Object} [body={}]
 * @returns {Promise<ApiResponse<Artifact>>}
 */
async function updateArtifact(id, body = {}) {
  if (id === undefined || id === null || id === "") {
    return { error: { code: 400, message: "Artifact id is required" } };
  }
  if (!body || typeof body !== "object") {
    return { error: { code: 400, message: "Request body is required" } };
  }
  return request("PATCH", `/artifacts/${id}`, body, false);
}

/**
 * Delete an artifact.
 * @param {string|number} id
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteArtifact(id) {
  if (id === undefined || id === null || id === "") {
    return { error: { code: 400, message: "Artifact id is required" } };
  }
  return request("DELETE", `/artifacts/${id}`, null, false);
}

/**
 * Convert an attachment to an artifact.
 * @param {Object} [body={}]
 * @param {string|number} body.attachment_id
 * @returns {Promise<ApiResponse<Artifact>>}
 */
async function convertUpload(body = {}) {
  if (!body || typeof body !== "object" || !body.attachment_id) {
    return {
      error: { code: 400, message: "attachment_id is required" },
    };
  }
  return request("POST", "/artifacts/convert-upload", body, false);
}

export {
  getArtifacts,
  getArtifact,
  createArtifact,
  updateArtifact,
  deleteArtifact,
  convertUpload,
  request,
};