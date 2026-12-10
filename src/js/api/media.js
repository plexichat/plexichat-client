/**
 * @fileoverview Media upload methods.
 * @module api/media
 */

import { request, requestUpload } from './core.js';
import { state } from './state.js';
import { prepareFetch } from './url-safety.js';

/**
 * Upload a file to an endpoint.
 * @param {string} endpoint
 * @param {File} file
 * @returns {Promise<ApiResponse<{url: string, attachment_id: string}>>}
 */
async function uploadFile(endpoint, file) {
  const formData = new FormData();
  formData.append("file", file);
  // The shared pipeline adds the auth headers, refreshes an expired session
  // instead of force-logging-out, normalises failures into {error}, and
  // invalidates the affected caches; the raw fetch here did none of that.
  return requestUpload(endpoint, formData);
}

/**
 * Upload avatar.
 * @param {File} file
 * @returns {Promise<ApiResponse<{url: string}>>}
 */
async function uploadAvatar(file) {
  return uploadFile("/users/@me/avatar", file);
}

/**
 * Upload server icon.
 * @param {string|number} serverId
 * @param {File} file
 * @returns {Promise<ApiResponse<{url: string}>>}
 */
async function uploadServerIcon(serverId, file) {
  return uploadFile(`/servers/${encodeURIComponent(String(serverId))}/icon`, file);
}

/**
 * Upload attachment to channel.
 * @param {string|number} channelId
 * @param {File} file
 * @returns {Promise<ApiResponse<{url: string, attachment_id: string}>>}
 */
async function uploadAttachment(channelId, file) {
  return uploadFile(`/channels/${encodeURIComponent(String(channelId))}/attachments`, file);
}

/**
 * Report content hash for moderation.
 * @param {string} hashValue
 * @param {string} reason
 * @param {Object} [details]
 * @param {Object} [options={}]
 * @param {string} [options.phashValue]
 * @param {string|number} [options.uploaderId]
 * @param {string|number} [options.messageId]
 * @param {string} [options.attachmentUrl]
 * @param {boolean} [options.blockUploader]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function reportContentHash(hashValue, reason, details = null, options = {}) {
  const data = {
    hash_value: hashValue,
    reason,
    details,
    phash_value: options.phashValue || null,
    uploader_id: options.uploaderId || null,
    message_id: options.messageId || null,
    attachment_url: options.attachmentUrl || null,
    block_uploader: options.blockUploader || false,
  };
  return request("POST", "/media/report", data);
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

/**
 * Compute image hash (client-side approximation).
 * @returns {Promise<string|null>}
 */
async function computeImageHash() {
  return null;
}

/**
 * Check hash status.
 * @param {string} hashValue
 * @returns {Promise<ApiResponse<{blocked: boolean, reason: string}>>}
 */
async function checkHashStatus(hashValue) {
  // encodeURIComponent keeps separators, query and fragment characters in a
  // caller-supplied hash from rewriting the endpoint path (new URL() would
  // otherwise normalise `../` and `#`/`?` into a different same-origin route).
  return request("GET", `/media/hash/${encodeURIComponent(String(hashValue))}/status`);
}

/**
 * Get compression status.
 * @returns {Promise<ApiResponse<{enabled: boolean, stats: Object}>>}
 */
async function getCompressionStatus() {
  return request("GET", "/media/compression/status");
}

/**
 * Create upload session for chunked upload.
 * @param {string} filename
 * @param {string} contentType
 * @param {number} totalSize
 * @returns {Promise<ApiResponse<UploadSession>>}
 */
async function createUploadSession(filename, contentType, totalSize) {
  return request("POST", "/media/upload/session", {
    filename,
    content_type: contentType,
    total_size: totalSize,
  });
}

/**
 * Upload a chunk.
 * @param {string} sessionId
 * @param {number} chunkIndex
 * @param {Blob|ArrayBuffer|ArrayBufferView} chunkData - A file slice (preferred:
 *   no copy) or raw bytes.
 * @param {string} [checksum]
 * @returns {Promise<ApiResponse<{success: boolean, progress_percent: number, is_complete: boolean}>>}
 */
async function uploadChunk(sessionId, chunkIndex, chunkData, checksum = null) {
  const formData = new FormData();
  // FormData carries a Blob as-is. Re-wrapping one in `new Blob([...])` copies
  // the entire chunk (up to MAX_CHUNK_BYTES) into a second buffer; smartUpload
  // already holds the file.slice() Blob, so only raw buffers need wrapping.
  formData.append(
    "file",
    chunkData instanceof Blob ? chunkData : new Blob([chunkData]),
  );

  // encodeURIComponent/URLSearchParams keep caller-supplied ids and checksums
  // from escaping the path segment or injecting extra query parameters.
  const params = new URLSearchParams({ chunk_index: String(chunkIndex) });
  if (checksum) params.set("chunk_checksum", String(checksum));
  const url = `/media/upload/chunk/${encodeURIComponent(String(sessionId))}?${params.toString()}`;

  return requestUpload(url, formData);
}

/**
 * Complete upload session.
 * @param {string} sessionId
 * @returns {Promise<ApiResponse<{url: string, attachment_id: string}>>}
 */
async function completeUploadSession(sessionId) {
  return request("POST", `/media/upload/complete/${encodeURIComponent(String(sessionId))}`);
}

/**
 * Cancel upload session.
 * @param {string} sessionId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function cancelUploadSession(sessionId) {
  return request("DELETE", `/media/upload/session/${encodeURIComponent(String(sessionId))}`);
}

/**
 * Get active upload sessions.
 * @returns {Promise<ApiResponse<UploadSession[]>>}
 */
async function getUploadSessions() {
  return request("GET", "/media/upload/sessions");
}

/**
 * Hard bounds for a server-supplied chunked-upload plan.
 *
 * `chunk_size` and `total_chunks` arrive in the /media/upload/session response
 * and used to drive the loop below verbatim. A broken or hostile session that
 * reports `chunk_size: 1, total_chunks: 1e9` made the client slice, SHA-256 hash
 * and (three times, with backoff) POST a billion chunks, pinning the tab and
 * exhausting memory/CPU. Treat both fields as untrusted: they must be bounded
 * integers that actually describe the local file before any work is done.
 */
export const MAX_CHUNK_BYTES = 64 * 1024 * 1024;
export const MAX_UPLOAD_CHUNKS = 4096;
export const MAX_UPLOAD_SESSION_ID_CHARS = 512;

/**
 * Validate a server-supplied upload session into a bounded, safe plan.
 * @param {*} session - Parsed /media/upload/session response
 * @param {number} fileSize - Size of the local File being uploaded
 * @returns {{sessionId: string, chunkSize: number, totalChunks: number}|null}
 *   null when the session is missing, malformed or would drive an unbounded /
 *   nonsensical upload loop.
 */
export function normalizeUploadPlan(session, fileSize) {
  if (!session || typeof session !== "object") return null;

  let sessionId;
  try {
    sessionId = String(session.session_id);
  } catch {
    return null;
  }
  // The id is interpolated into a request path (encodeURIComponent); bound it
  // so a hostile response cannot build a multi-megabyte URL.
  if (!sessionId || sessionId.length > MAX_UPLOAD_SESSION_ID_CHARS) return null;

  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) return null;
  const { chunk_size: chunkSize, total_chunks: totalChunks } = session;
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0 || chunkSize > MAX_CHUNK_BYTES) return null;
  if (!Number.isSafeInteger(totalChunks) || totalChunks <= 0 || totalChunks > MAX_UPLOAD_CHUNKS) return null;

  // The count must match the file at the reported chunk size. A larger count
  // walks past EOF producing empty chunks; a smaller one silently truncates.
  // Both mean the session is broken or hostile, so fail closed.
  if (totalChunks > Math.ceil(fileSize / chunkSize)) return null;

  return { sessionId, chunkSize, totalChunks };
}

/**
 * Smart upload - auto chunked for large files.
 * @param {File} file
 * @param {Function} [onProgress]
 * @returns {Promise<MediaUploadResult>}
 */
async function smartUpload(file, onProgress = null) {
  const CHUNK_THRESHOLD = 5 * 1024 * 1024;

  if (file.size <= CHUNK_THRESHOLD) {
    return { chunked: false, file };
  }

  const session = await createUploadSession(
    file.name,
    file.type || "application/octet-stream",
    file.size,
  );
  if (session.error) {
    return session;
  }

  // Fail closed instead of trusting whatever the server reported. Without
  // this, one malformed session can drive an effectively unbounded loop.
  const plan = normalizeUploadPlan(session, file.size);
  if (!plan) {
    return { error: { code: 0, message: "Invalid or unsafe upload session" } };
  }
  const { sessionId, chunkSize, totalChunks } = plan;
  let uploadedChunks = 0;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    const chunk = file.slice(start, end);
    const chunkData = await chunk.arrayBuffer();

    // Send a SHA-256 checksum so the server can verify chunk integrity.
    const digest = await crypto.subtle.digest("SHA-256", chunkData);
    const checksum = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    let result = null;
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      // Hand the sliced Blob to uploadChunk so the request body references the
      // file bytes instead of copying the chunk into a second Blob.
      result = await uploadChunk(sessionId, i, chunk, checksum);
      if (result && result.success) break;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => {
          setTimeout(resolve, 500 * attempt);
        });
      }
    }
    if (!result || !result.success) {
      const errDetail = result && result.error;
      const errMsg =
        (errDetail && (errDetail.message || errDetail.error?.message)) ||
        String(errDetail ?? "Chunk upload failed");
      return { error: { message: errMsg } };
    }

    uploadedChunks++;
    if (onProgress) {
      onProgress({
        uploaded: uploadedChunks,
        total: totalChunks,
        percent: result.progress_percent,
      });
    }

    if (result.is_complete) break;
  }

  const completeResult = await completeUploadSession(sessionId);
  return { chunked: true, ...completeResult };
}

/**
 * Fetch media securely with auth headers.
 * @param {string} url
 * @returns {Promise<{url: string, blob: Blob} | ApiResponse<never>>}
 */
async function fetchMediaSecure(url) {
  if (!url) {
    console.error("[PlexiAPI.fetchMediaSecure] No URL provided");
    return { error: { code: 400, message: "URL is required" } };
  }

  const headers = {};
  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  if (state.accessToken) {
    headers["X-API-Access-Token"] = state.accessToken;
  }

  const prepared = prepareFetch(url, { headers });
  if (!prepared) {
    return { error: { code: 400, message: "Refusing an unsafe media URL" } };
  }

  try {
    const response = await fetch(prepared.url, { headers: prepared.headers, credentials: prepared.credentials });
    if (!response.ok) {
      return {
        error: { code: response.status, message: "Failed to fetch media" },
      };
    }
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), blob };
  } catch (error) {
    return { error: { code: 0, message: error.message } };
  }
}

/**
 * Revoke a blob URL.
 * @param {string} blobUrl
 */
function revokeMediaUrl(blobUrl) {
  if (blobUrl && blobUrl.startsWith("blob:")) {
    URL.revokeObjectURL(blobUrl);
  }
}

export {
  uploadFile,
  uploadAvatar,
  uploadServerIcon,
  uploadAttachment,
  reportContentHash,
  reportMessage,
  reportUser,
  computeImageHash,
  checkHashStatus,
  getCompressionStatus,
  createUploadSession,
  uploadChunk,
  completeUploadSession,
  cancelUploadSession,
  getUploadSessions,
  smartUpload,
  fetchMediaSecure,
  revokeMediaUrl,
};