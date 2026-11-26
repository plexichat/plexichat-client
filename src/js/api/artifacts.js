/**
 * @fileoverview Artifact methods.
 * @module api/artifacts
 */

import { request } from './core.js';
import { isSafeSessionBlobUrl, prepareFetch } from './url-safety.js';

/**
 * Reduce a server-supplied download filename to a single safe basename.
 *
 * Content-Disposition is derived data: a compromised or MITM'd server can put
 * path separators, control characters or quotes in it. Assigning that string
 * to an anchor's `download` attribute is a filename/path-injection sink, so
 * keep only the last path component and strip anything unsafe. Mirrors the
 * same invariant already enforced for downloadDataExport() in users.js.
 *
 * @param {*} value
 * @param {string} [fallback]
 * @returns {string}
 */
function sanitizeDownloadFilename(value, fallback = "download.bin") {
  let name = typeof value === "string" ? value : "";
  try {
    name = decodeURIComponent(name);
  } catch {
    // A literal '%' is legal in a filename; keep the raw value on decode failure.
  }
  name = name.split(/[\\/]/).pop() || "";
  name = name.replace(/["'<>|]/g, "");
  // Char-code filter avoids a no-control-regex lint error, same result.
  name = Array.from(name).filter((ch) => {
    const code = ch.charCodeAt(0);
    return code >= 0x20 && code !== 0x7f;
  }).join("");
  name = name.replace(/^\.+/, "");
  return name.slice(0, 200) || fallback;
}

/**
 * Resolve whether the delete affordance for an artifact may be shown.
 *
 * M42: the detail modal previously hardcoded `canDelete = true`, so every
 * viewer saw a Delete button they could not use (the server then rejected
 * the request with 403). The gate is now: the server's authoritative
 * `my_permissions.can_delete` when present (fail-closed on an explicit
 * `false`, even for the author), otherwise a strict String() author match.
 * `can_edit` deliberately does NOT imply delete rights — editors without a
 * delete grant must not see the button. Unknown viewers (no user and no
 * server grant) are read-only.
 *
 * Snowflake IDs exceed Number.MAX_SAFE_INTEGER, so both sides are compared
 * with String() and never passed through Number()/parseInt().
 *
 * @param {object} artifact Artifact row (author_id, my_permissions).
 * @param {object|null} [currentUser] window.AppState.currentUser shape.
 * @returns {boolean}
 */
export function resolveArtifactCanDelete(artifact, currentUser) {
  if (!artifact || typeof artifact !== 'object') return false;
  const perms = artifact.my_permissions;
  // Read the grant from an OWN property. A polluted Object.prototype that
  // supplies `can_delete` must never fabricate delete rights for a viewer the
  // server did not authorize. (Keeps fail-closed on an explicit own `false`.)
  if (perms && typeof perms === 'object'
      && Object.prototype.hasOwnProperty.call(perms, 'can_delete')
      && typeof perms.can_delete === 'boolean') {
    return perms.can_delete;
  }
  if (!currentUser || typeof currentUser !== 'object') return false;
  const myId = Object.prototype.hasOwnProperty.call(currentUser, 'id') && currentUser.id != null
    ? currentUser.id
    : (Object.prototype.hasOwnProperty.call(currentUser, 'user_id') ? currentUser.user_id : undefined);
  if (myId == null || myId === '') return false;
  // Identity is likewise read from own properties only, so a polluted
  // `author_id` cannot manufacture an ownership match.
  if (!Object.prototype.hasOwnProperty.call(artifact, 'author_id') || artifact.author_id == null) return false;
  return String(artifact.author_id) === String(myId);
}

/**
 * List artifacts with filters.
 * @param {Object} [filters={}]
 * @param {string|number} [filters.conversation_id]
 * @param {string|number} [filters.channel_id]
 * @param {string|number} [filters.server_id]
 * @param {string|number} [filters.author_id]
 * @param {string} [filters.artifact_type]
 * @param {string} [filters.status_filter] - Server-side status filter ("active", "completed", ...). Sent as `status_filter`; the server route only reads `status_filter`, so the legacy `status` key was a silent no-op.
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
    // M3: the server list route filters on `status_filter` (see
    // src/api/routes/artifacts.py), not `status` — sending `status` was
    // silently ignored and filtering appeared to work while returning
    // the unfiltered list.
    status_filter: "status_filter",
    recorded: "recorded",
    has_transcript: "has_transcript",
    search: "search",
    sort_by: "sort_by",
    sort_order: "sort_order",
    limit: "limit",
    offset: "offset",
    include_payload: "include_payload",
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
  // M43: snowflake IDs exceed Number.MAX_SAFE_INTEGER — carry the exact
  // string end-to-end (String, never Number/parseInt) so large IDs survive.
  return request("GET", `/artifacts/${encodeURIComponent(String(id))}`, null, false);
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
  // M43: exact-string snowflake id (see getArtifact).
  return request("PATCH", `/artifacts/${encodeURIComponent(String(id))}`, body, false);
}

/**
 * List an artifact's persisted operations (revision history).
 * @param {string|number} id
 * @param {Object} [opts]
 * @param {number} [opts.afterSeq=0] Only return ops with seq > this.
 * @param {number} [opts.limit=100]
 * @returns {Promise<ApiResponse<{artifact_id: string, ops: Array}>>}
 */
async function getArtifactOps(id, { afterSeq = 0, limit = 100 } = {}) {
  if (id === undefined || id === null || id === "") {
    return { error: { code: 400, message: "Artifact id is required" } };
  }
  const params = new URLSearchParams({
    after_seq: String(Math.max(0, Number(afterSeq) || 0)),
    limit: String(Math.max(1, Math.min(2000, Number(limit) || 100))),
  });
  return request(
    "GET",
    `/artifacts/${encodeURIComponent(String(id))}/ops?${params.toString()}`,
    null,
    false,
  );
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
  // M43: exact-string snowflake id (see getArtifact).
  return request("DELETE", `/artifacts/${encodeURIComponent(String(id))}`, null, false);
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

const EXPORT_FORMATS = new Set([
  "html",
  "pdf",
  "md",
  "odt",
  "txt",
  "plexiscribe",
  "plexiscript",
  "plexiboard",
]);

/**
 * Export an artifact as a downloadable file rendered by the server.
 *
 * The server export endpoint streams raw bytes (not the JSON envelope the
 * `request` helper parses), so this performs an authenticated fetch directly
 * and triggers a browser download from the returned blob.
 *
 * @param {string|number} id
 * @param {string} format One of the EXPORT_FORMATS values.
 * @returns {Promise<ApiResponse<{success: boolean, filename?: string}>>}
 */
async function exportArtifact(id, format = "html") {
  if (id === undefined || id === null || id === "") {
    return { error: { code: 400, message: "Artifact id is required" } };
  }
  const fmt = EXPORT_FORMATS.has(String(format)) ? String(format) : "html";
  const base = String(
    window.PlexiAPI?.baseUrl || window.PLEXICHAT_API_URL || "",
  ).replace(/\/+$/, "");
  if (!base) {
    return { error: { code: 0, message: "API base URL is unavailable" } };
  }

  const headers = {};
  const token = window.PlexiAPI?.token || null;
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const accessToken = sessionStorage.getItem("plexichat_api_access_token");
    if (accessToken) headers["X-API-Access-Token"] = accessToken;
  } catch {
    // Storage may be blocked; cookie + bearer auth remain valid.
  }

  try {
    const prepared = prepareFetch(
      `${base}/artifacts/${encodeURIComponent(String(id))}/export?export_format=${fmt}`,
      { credentials: "include", headers },
    );
    if (!prepared) {
      return { error: { code: 0, message: "Refusing an unsafe fetch target" } };
    }
    const response = await fetch(
      prepared.url,
      { method: "GET", headers: prepared.headers, credentials: prepared.credentials },
    );
    if (!response.ok) {
      let message = `Export failed (${response.status})`;
      try {
        const body = await response.json();
        message = body?.error?.message || message;
      } catch {
        // Non-JSON error body; keep the status-based message.
      }
      return { error: { code: response.status, message } };
    }
    const blob = await response.blob();
    let filename = `export.${fmt}`;
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename\*?=(?:UTF-8''|["'])([^"';]+)/i.exec(disposition)
      || /filename=["']?([^"';]+)["']?/i.exec(disposition);
    if (match) {
      try {
        filename = decodeURIComponent(match[1].replace(/^UTF-8''/, ""));
      } catch {
        filename = match[1];
      }
    }
    // Content-Disposition is server-derived; reduce it to a safe basename
    // before it reaches the anchor's `download` attribute.
    filename = sanitizeDownloadFilename(filename, `export.${fmt}`);
    const url = URL.createObjectURL(blob);
    if (!isSafeSessionBlobUrl(url)) {
      return { error: { code: 0, message: "Export produced an unsafe download URL" } };
    }
    const anchor = document.createElement("a");
    // Safe: a blob: URL minted by createObjectURL above, validated by the gate.
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { success: true, filename };
  } catch (error) {
    return { error: { code: 0, message: error.message || "Export failed" } };
  }
}

export {
  getArtifacts,
  getArtifact,
  getArtifactOps,
  createArtifact,
  updateArtifact,
  deleteArtifact,
  convertUpload,
  exportArtifact,
  request,
};