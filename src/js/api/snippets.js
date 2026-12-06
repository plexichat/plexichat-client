/**
 * @fileoverview Saved snippet ("quick reply") methods.
 * @module api/snippets
 */

import { request } from './core.js';

/**
 * List the current user's saved snippets.
 * @returns {Promise<ApiResponse<{snippets: Snippet[], max: number}>>}
 */
async function listSnippets() {
  // The manager always re-reads after a mutation; skipping the GET cache keeps
  // a just-saved/edited/deleted snippet from reappearing stale.
  return request("GET", "/features/snippets", null, false);
}

/**
 * Save a new snippet.
 * @param {string} name
 * @param {string} content
 * @returns {Promise<ApiResponse<{snippet: Snippet}>>}
 */
async function createSnippet(name, content) {
  return request("POST", "/features/snippets", { name, content });
}

/**
 * Update one of the current user's snippets.
 * @param {string|number} snippetId
 * @param {{name?: string, content?: string}} data
 * @returns {Promise<ApiResponse<{snippet: Snippet}>>}
 */
async function updateSnippet(snippetId, data) {
  return request(
    "PATCH",
    `/features/snippets/${encodeURIComponent(String(snippetId))}`,
    data,
  );
}

/**
 * Delete one of the current user's snippets.
 * @param {string|number} snippetId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteSnippet(snippetId) {
  return request(
    "DELETE",
    `/features/snippets/${encodeURIComponent(String(snippetId))}`,
  );
}

export { listSnippets, createSnippet, updateSnippet, deleteSnippet };
