/**
 * Plexichat Collaborative Whiteboard Artifact
 *
 * A live, multi-user freehand whiteboard built on the native Canvas 2D API. It
 * is a first-class artifact of type `whiteboard` and uses the same real-time
 * fabric as the code/text editor:
 *   - ARTIFACT_SUBSCRIBE (60) / ARTIFACT_UNSUBSCRIBE (61) to join/leave the
 *     live session for an artifact,
 *   - ARTIFACT_OP (62) to publish operations (`stroke`, `cursor`,
 *     `snapshot_request`) to other subscribers,
 *   - ARTIFACT_SYNC (63) to receive authoritative snapshots from the gateway.
 *
 * The persisted snapshot lives in the artifact payload as a .plexiboard JSON
 * blob (`payload.board`), the live stroke/cursor ops stream over the WebSocket,
 * and periodic snapshots are flushed back via `PlexiAPI.updateArtifact` so a
 * reopened whiteboard restores the last saved board.
 *
 * Entry points (called by the artifacts pane / G12 create flow):
 *   window.openWhiteboard(artifact)
 *   window.createWhiteboard(scope?)
 */

import { createBoardIo } from "./whiteboard/io.js";
import { createDraw } from "./whiteboard/draw.js";
import { createHistoryUi } from "./whiteboard/history.js";
import { createSelectUi } from "./whiteboard/select.js";
import { createConnectorsUi } from "./whiteboard/connectors.js";
import { createCollab } from "./whiteboard/collab.js";
import { createTemplatesUi } from "./whiteboard/templates.js";
import { createToolsUi } from "./whiteboard/tools.js";
import { createMarqueeUi } from "./whiteboard/marquee.js";
import { createArrangeUi } from "./whiteboard/arrange-ui.js";
import { createImagesUi } from "./whiteboard/images.js";
import { createMinimapNotes } from "./whiteboard/minimap-notes.js";
import { createLifecycle } from "./whiteboard/lifecycle.js";
import { createOpenClose } from "./whiteboard/open-close.js";
// Escape with the canonical static helper, never the mutable `window.escapeHtml`
// bridge published by ui/index.js. That bridge is a plain writable global: a
// page script, a DOM-clobbering gadget or a load-order race can replace it with
// an identity function, turning the server-controlled capability message in
// showCapabilityNotice() into live markup (stored XSS). Static import is the
// exact same function, so behaviour is unchanged.
import { escapeHtml } from "./ui/sanitize.js";

var WhiteboardManager = (function () {
  "use strict";

  const MODAL_ID = "whiteboard-modal";
  const PHOSPHOR_ICON = "ph-chalkboard";
  const SNAPSHOT_INTERVAL_MS = 10000;
  const CURSOR_THROTTLE_MS = 50;
  const MAX_CURSORS_AGE_MS = 8000;

  // Stable palette used to colour remote participants deterministically.
  const PEER_COLORS = [
    "#b78bff",
    "#36c5ff",
    "#29d99b",
    "#ff9b6b",
    "#ff7b9c",
    "#ffd166",
    "#7bd1ff",
    "#c2ff8f",
  ];

  // Mutable state for the currently-open whiteboard.
  const state = {
    artifact: null,
    artifactId: null,
    canvas: null,
    ctx: null,
    overlay: null,
    overlayCtx: null,
    color: "#e6e6e6",
    lineWidth: 3,
    readOnly: false,
    subscribed: false,
    closed: true,
    drawing: false,
    currentStroke: null,
    // Set on every local mutation and cleared after a successful snapshot
    // flush, so idle boards never re-serialize/re-upload an identical PNG.
    dirty: false,
    // Bumped on every open. A flush captures it before awaiting the upload and
    // only commits its payload/dirty clear while it still matches, so a
    // continuation from a closed board cannot land in a reopened one.
    boardGeneration: 0,
    strokes: [],
    undoStack: [],
    redoStack: [],
    snapshotTimer: null,
    cursorTimer: null,
    lastCursorSent: 0,
    peers: new Map(),
    lastPointerPos: { x: 0, y: 0 },
    // Roster of participants (announced via presence ops) and the shapes/text
    // elements inserted from the template library (rendered above strokes).
    participants: new Map(),
    shapes: [],
    textElements: [],
    templatesOpen: false,
    // Infinite-canvas viewport transform. All content is stored in world
    // (CSS-pixel) coordinates; the view pans/zooms around that world space.
    view: { zoom: 1, panX: 0, panY: 0 },
    panning: false,
    panStart: null,
    spaceHeld: false,
    // ---- Editing tools (select / move / resize / connector / frame) -----
    // Active tool: "pen" | "select" | "connector" | "frame". The select tool
    // hit-tests shapes/text and supports move + resize + inline text editing.
    tool: "pen",
    // Current selection: { kind: "shape"|"text"|"connector"|"frame", id }.
    selection: null,
    // Active drag gesture: { kind, id, mode: "move"|"resize"|"frame-draw",
    // handle, startWorld, startProps }.
    drag: null,
    // Connector drawing: { fromId, fromAnchor, toX, toY } while in flight.
    connectorDraft: null,
    // Inline text editor state: { id } while editing a text element.
    editingText: null,
    // Connectors (edge-anchored links between shapes) and frames (labeled
    // containers that move their children as a unit).
    connectors: [],
    frames: [],
    // Multi-select (shift-click / marquee), groups (move-as-one), embedded
    // images (bounded data URLs), and board comments (positioned notes).
    multiSelection: [],
    marquee: null,
    groups: [],
    images: [],
    notes: [],
    minimapVisible: true,
    minimapTimer: null,
    notePopup: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtmlText(text) {
    // Always the statically imported escaper. The old `window.escapeHtml`
    // read let a clobbered bridge emit the server-provided value unescaped,
    // and the local fallback omitted `'` entirely (unsafe in single-quoted
    // attributes). The canonical helper escapes all five characters.
    return escapeHtml(text);
  }

  function currentUserId() {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
  }

  function currentUserName() {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return "You";
    return me.username || me.display_name || ("User " + currentUserId());
  }

  function canEdit(artifact) {
    // Prefer the server's authoritative per-artifact projection when present;
    // it is computed by the exact authorization path that enforces edits.
    // Grants are read from OWN properties only so a polluted prototype cannot
    // invent edit rights via inherited `can_edit` / `artifact.edit` keys.
    if (artifact && artifact.my_permissions && typeof artifact.my_permissions === "object") {
      return Object.prototype.hasOwnProperty.call(artifact.my_permissions, "can_edit")
        && artifact.my_permissions.can_edit === true;
    }
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return false; // fail closed: unknown user is never editable
    const myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
    const perms = me.permissions || me.server_permissions || {};
    if (typeof perms === "object"
        && Object.prototype.hasOwnProperty.call(perms, "artifact.edit")
        && perms["artifact.edit"]) return true;
    if (window.AppState && window.AppState.currentServer) {
      const sp = window.AppState.currentServer.permissions;
      if (sp && typeof sp === "object"
          && Object.prototype.hasOwnProperty.call(sp, "artifact.edit")
          && sp["artifact.edit"]) return true;
    }
    return false;
  }

  function isWhiteboardAvailable() {
    if (typeof window.PlexiAPI !== "undefined" &&
        typeof window.PlexiAPI.getCapabilities === "function") {
      // Capabilities may have been cached by the artifacts pane already.
    }
    const caps = window.AppState && window.AppState.capabilities;
    if (caps && caps.artifacts_whiteboard) {
      return caps.artifacts_whiteboard.state === "available";
    }
    return true; // unknown state — let the backend enforce; UI stays enabled.
  }

  function capabilityMessage() {
    const caps = window.AppState && window.AppState.capabilities;
    if (caps && caps.artifacts_whiteboard &&
        caps.artifacts_whiteboard.state !== "available") {
      return (
        caps.artifacts_whiteboard.message ||
        "The whiteboard feature is currently unavailable."
      );
    }
    return "The whiteboard feature is currently unavailable.";
  }

  function colorForPeer(actorId) {
    if (actorId == null) return "#b78bff";
    let hash = 0;
    const s = String(actorId);
    for (let i = 0; i < s.length; i++) {
      hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    }
    return PEER_COLORS[hash % PEER_COLORS.length];
  }

  // ---- Capabilities ------------------------------------------------------

  async function ensureCapabilities() {
    if (window.AppState && window.AppState.capabilities) return;
    try {
      const result = await window.PlexiAPI.getCapabilities();
      if (result && !result.error) {
        window.AppState = window.AppState || {};
        window.AppState.capabilities = result;
      }
    } catch {
      /* capability checks are best-effort */
    }
  }

  // ---- Scope resolution (mirrors the artifacts pane) ---------------------

  function resolveScope(scope) {
    if (scope && (scope.conversation_id || scope.server_id || scope.channel_id)) {
      return Object.assign({}, scope);
    }
    const channel = window.AppState && window.AppState.currentChannel;
    const server = window.AppState && window.AppState.currentServer;
    const serverId = server && server.id
      ? server.id
      : channel && channel.server_id;
    const channelType = channel && channel.channel_type;
    const isDM =
      channelType === "dm" ||
      channelType === "group_dm" ||
      channelType === "notes" ||
      !serverId ||
      String(serverId) === "0";
    if (isDM && channel) return { conversation_id: channel.id };
    const out = {};
    if (serverId) out.server_id = serverId;
    if (channel) out.channel_id = channel.id;
    return out;
  }

  // ---- Snapshot encode/decode -------------------------------------------

  function serializeCanvas(canvas) {
    if (!canvas) return null;
    try {
      return canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  function applySnapshotDataUrl(dataUrl) {
    if (!dataUrl || !state.canvas) return;
    const img = new Image();
    img.onload = () => {
      if (!state.ctx) return;
      state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
      state.ctx.drawImage(img, 0, 0, state.canvas.width, state.canvas.height);
    };
    img.src = dataUrl;
  }

  function loadSnapshotFromPayload(artifact) {
    const payload = (artifact && artifact.payload) || {};
    if (payload.snapshot) applySnapshotDataUrl(payload.snapshot);
  }

  // A .plexiboard file is untrusted JSON. Coerce every collection to a bounded
  // array and sanitize text/color/coordinate fields so a crafted file cannot
  // inject huge payloads, non-numeric coordinates, or a scriptable data URL.
  const MAX_BOARD_ELEMENTS = 20000;

  function sanitizeEndpoint(end) {
    if (!end || typeof end !== "object") return null;
    if (end.fixed && typeof end.fixed === "object") {
      return { fixed: { x: Number(end.fixed.x) || 0, y: Number(end.fixed.y) || 0 } };
    }
    if (typeof end.shapeId === "string") {
      var anchor = end.anchor === "left" || end.anchor === "right" || end.anchor === "top" || end.anchor === "bottom" ? end.anchor : "auto";
      return { shapeId: end.shapeId.slice(0, 64), anchor: anchor };
    }
    return null;
  }

  function sanitizeBoard(board) {
    if (!board || typeof board !== "object") return null;
    const clean = { strokes: [], shapes: [], text_elements: [], connectors: [], frames: [], images: [], groups: [], notes: [] };
    if (Array.isArray(board.strokes)) clean.strokes = board.strokes.slice(0, MAX_BOARD_ELEMENTS);
    if (Array.isArray(board.shapes)) clean.shapes = board.shapes.slice(0, MAX_BOARD_ELEMENTS);
    if (Array.isArray(board.text_elements)) {
      clean.text_elements = board.text_elements.slice(0, MAX_BOARD_ELEMENTS).map(function (el) {
        if (!el || typeof el !== "object") return null;
        return {
          id: typeof el.id === "string" ? el.id.slice(0, 64) : undefined,
          x: Number(el.x) || 0,
          y: Number(el.y) || 0,
          size: Number(el.size) || 16,
          color: String(el.color || "#ffffff").slice(0, 32),
          text: typeof el.text === "string" ? el.text.slice(0, 5000) : "",
        };
      }).filter(Boolean);
    }
    if (Array.isArray(board.connectors)) {
      clean.connectors = board.connectors.slice(0, MAX_BOARD_ELEMENTS).map(function (c) {
        if (!c || typeof c !== "object") return null;
        return {
          id: typeof c.id === "string" ? c.id.slice(0, 64) : undefined,
          from: sanitizeEndpoint(c.from),
          to: sanitizeEndpoint(c.to),
          color: String(c.color || "#36c5ff").slice(0, 32),
          width: Math.max(1, Math.min(Number(c.width) || 2, 20)),
        };
      }).filter(function (c) { return c && c.from && c.to; });
    }
    if (Array.isArray(board.frames)) {
      clean.frames = board.frames.slice(0, MAX_BOARD_ELEMENTS).map(function (f) {
        if (!f || typeof f !== "object") return null;
        return {
          id: typeof f.id === "string" ? f.id.slice(0, 64) : undefined,
          x: Number(f.x) || 0,
          y: Number(f.y) || 0,
          w: Math.max(0, Number(f.w) || 0),
          h: Math.max(0, Number(f.h) || 0),
          label: String(f.label || "Section").slice(0, 120),
          color: String(f.color || "#7b8cff").slice(0, 32),
          fill: String(f.fill || "rgba(123,140,255,0.06)").slice(0, 64),
          childIds: Array.isArray(f.childIds) ? f.childIds.slice(0, MAX_BOARD_ELEMENTS).map(String) : [],
        };
      }).filter(Boolean);
    }
    // Embedded images: bounded count and bounded per-image data URL size so a
    // crafted file cannot bloat the payload beyond the artifact cap.
    if (Array.isArray(board.images)) {
      clean.images = board.images.slice(0, 50).map(function (im) {
        if (!im || typeof im !== "object") return null;
        var src = typeof im.src === "string" && im.src.indexOf("data:image/") === 0
          ? im.src.slice(0, 700000)
          : null;
        if (!src) return null;
        return {
          id: typeof im.id === "string" ? im.id.slice(0, 64) : undefined,
          x: Number(im.x) || 0,
          y: Number(im.y) || 0,
          w: Math.max(8, Math.min(Number(im.w) || 100, 4000)),
          h: Math.max(8, Math.min(Number(im.h) || 80, 4000)),
          src: src,
        };
      }).filter(Boolean);
    }
    if (Array.isArray(board.groups)) {
      clean.groups = board.groups.slice(0, 500).map(function (g) {
        if (!g || typeof g !== "object") return null;
        return {
          id: typeof g.id === "string" ? g.id.slice(0, 64) : undefined,
          childIds: Array.isArray(g.childIds) ? g.childIds.slice(0, MAX_BOARD_ELEMENTS).map(String) : [],
        };
      }).filter(function (g) { return g && Array.isArray(g.childIds); });
    }
    if (Array.isArray(board.notes)) {
      clean.notes = board.notes.slice(0, 500).map(function (n) {
        if (!n || typeof n !== "object") return null;
        return {
          id: typeof n.id === "string" ? n.id.slice(0, 64) : undefined,
          x: Number(n.x) || 0,
          y: Number(n.y) || 0,
          text: typeof n.text === "string" ? n.text.slice(0, 5000) : "",
          author: typeof n.author === "string" ? n.author.slice(0, 80) : "",
          ts: Number(n.ts) || 0,
          color: String(n.color || "#ffd166").slice(0, 32),
          resolved: n.resolved === true,
        };
      }).filter(Boolean);
    }
    if (
      typeof board.snapshot_png === "string" &&
      /^data:image\//i.test(board.snapshot_png)
    ) {
      clean.snapshot_png = board.snapshot_png;
    }
    if (board.canvas && typeof board.canvas === "object") {
      clean.canvas = {
        width: Math.max(1, Math.min(Number(board.canvas.width) || 0, 20000)),
        height: Math.max(1, Math.min(Number(board.canvas.height) || 0, 20000)),
      };
    }
    return clean;
  }

  function applyImportedBoard(clean) {
    if (!clean) return;
    if (clean.snapshot_png) applySnapshotDataUrl(clean.snapshot_png);
    state.strokes = clean.strokes;
    state.undoStack = [];
    state.redoStack = [];
    state.shapes = clean.shapes;
    state.textElements = clean.text_elements;
    state.connectors = clean.connectors || [];
    state.frames = clean.frames || [];
    state.images = clean.images || [];
    state.groups = clean.groups || [];
    state.notes = clean.notes || [];
  }

  // ---- .plexiboard format ------------------------------------------------

  function serializeBoard(artifact) {
    if (!state.canvas) return null;
    const board = {
      version: 2,
      updated_at: Date.now(),
      metadata: {
        artifact_id: artifact && artifact.id ? artifact.id : null,
        title: artifact && artifact.title ? artifact.title : null,
        author_id: currentUserId(),
        author_name: currentUserName(),
        participant_count: state.peers.size + 1,
        tools_used: ["pen"],
      },
      canvas: {
        width: state.canvas.width,
        height: state.canvas.height,
        background: "#1a1a2e",
        grid: { enabled: false, size: 20 },
      },
      strokes: state.strokes || [],
      text_elements: state.textElements || [],
      shapes: state.shapes || [],
      connectors: state.connectors || [],
      frames: state.frames || [],
      images: state.images || [],
      groups: state.groups || [],
      notes: state.notes || [],
      layers: [{ id: "layer-1", name: "Layer 1", visible: true, locked: false, z: 0 }],
      snapshot_png: serializeCanvas(state.canvas),
    };
    return JSON.stringify(board);
  }

  function loadBoardFromPayload(artifact) {
    const payload = (artifact && artifact.payload) || {};
    const boardData = payload.board || payload.snapshot;
    if (!boardData) return;
    try {
      const board = sanitizeBoard(typeof boardData === "string" ? JSON.parse(boardData) : boardData);
      if (board && (board.strokes.length || board.shapes.length || board.text_elements.length || board.snapshot_png)) {
        applyImportedBoard(board);
      } else {
        // Fallback to old format
        if (typeof boardData === "string" && boardData.indexOf("data:image") === 0) {
          applySnapshotDataUrl(boardData);
        } else {
          loadSnapshotFromPayload(artifact);
        }
      }
    } catch {
      loadSnapshotFromPayload(artifact);
    }
  }


  // ---- Create flow -------------------------------------------------------

  async function createWhiteboard(scope) {
    await ensureCapabilities();
    if (!isWhiteboardAvailable()) {
      showCapabilityNotice();
      if (typeof window.showToast === "function") {
        window.showToast(capabilityMessage(), "error");
      }
      return;
    }
    if (typeof window.PlexiAPI === "undefined" ||
        typeof window.PlexiAPI.createArtifact !== "function") {
      if (typeof window.showToast === "function") {
        window.showToast("Artifact API unavailable.", "error");
      }
      return;
    }

    const target = resolveScope(scope);
    const titled = currentUserName() + "'s whiteboard";
    const emptyBoard = JSON.stringify({
      version: 2,
      updated_at: Date.now(),
      metadata: {
        author_id: currentUserId(),
        author_name: currentUserName(),
        participant_count: 1,
        tools_used: ["pen"],
      },
      canvas: {
        width: 800,
        height: 600,
        background: "#1a1a2e",
        grid: { enabled: false, size: 20 },
      },
      strokes: [],
      text_elements: [],
      shapes: [],
      layers: [{ id: "layer-1", name: "Layer 1", visible: true, locked: false, z: 0 }],
      snapshot_png: null,
    });
    const body = Object.assign({}, target, {
      artifact_type: "whiteboard",
      title: titled,
      summary: "Collaborative whiteboard",
      status: "live",
      payload: { board: emptyBoard },
    });

    const res = await window.PlexiAPI.createArtifact(body);
    if (res && res.error) {
      if (typeof window.showToast === "function") {
        window.showToast(
          "Could not create whiteboard: " + (res.error.message || "forbidden"),
          "error",
        );
      }
      return;
    }
    const artifact = res && (res.artifact || res);
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Whiteboard created but no id was returned.", "error");
      }
      return;
    }
    if (typeof window.ArtifactsPane !== "undefined" &&
        typeof window.ArtifactsPane.refresh === "function") {
      window.ArtifactsPane.refresh();
    }
    openWhiteboard(artifact);
  }

  function showCapabilityNotice() {
    const pane = $("artifacts-pane");
    const notice = $("artifacts-capability-notice");
    if (pane && pane.classList.contains("hidden")) {
      if (typeof window.ArtifactsPane !== "undefined" &&
          typeof window.ArtifactsPane.openPane === "function") {
        // Reveal through the pane owner so its syncToggleLabel() runs and
        // the history-dismiss Back guard is armed (openPane registers on
        // reveal; a direct remove("hidden") here used to leave Back
        // navigating underneath the revealed pane).
        window.ArtifactsPane.openPane();
      } else {
        pane.classList.remove("hidden");
        const toggle = $("artifacts-toggle-btn");
        if (toggle) {
          toggle.classList.add("active");
          // This fallback path reveals the pane without going through
          // togglePane() / syncToggleLabel(), so keep the header
          // disclosure's announced state (and its name) in sync with the
          // now-visible artifacts pane.
          toggle.setAttribute("aria-expanded", "true");
          toggle.setAttribute("aria-label", "Hide artifacts");
          toggle.title = "Hide artifacts";
        }
        // Even on the fallback path, arm the Back guard via the shared
        // bridge when it is present so Back still dismisses this reveal.
        window.__pcxHistoryDismiss?.register?.("artifacts-pane", () => {
          pane.classList.add("hidden");
          const btn = $("artifacts-toggle-btn");
          if (btn) {
            btn.classList.remove("active");
            btn.setAttribute("aria-expanded", "false");
            btn.setAttribute("aria-label", "Show artifacts");
            btn.title = "Show artifacts";
          }
        });
      }
    }
    if (notice && typeof window.ArtifactsPane !== "undefined") {
      notice.innerHTML =
        `<div class="capability-notice capability-error"><i class="ph ph-warning-circle"></i>` +
        `<span>${escapeHtmlText(capabilityMessage())}</span></div>`;
      notice.classList.remove("hidden");
    }
  }

  function init() {
    window.openWhiteboard = openWhiteboard;
    window.createWhiteboard = createWhiteboard;
    if (!window.WhiteboardManager) window.WhiteboardManager = WhiteboardManager;

    if (window.__STANDALONE__ && window.__ARTIFACT_DATA__) {
      openWhiteboard(window.__ARTIFACT_DATA__);
    }
  }

  // ---- Extracted-section wiring (W3-RFB refactor) -------------------------
  // __ctx is fully populated before any extracted factory runs; the
  // factories only close over it, so cross-section calls stay order-safe.
  var __ctx = {};
  Object.assign(__ctx, {
    MODAL_ID,
    PHOSPHOR_ICON,
    SNAPSHOT_INTERVAL_MS,
    CURSOR_THROTTLE_MS,
    MAX_CURSORS_AGE_MS,
    state,
    $,
    escapeHtmlText,
    currentUserId,
    currentUserName,
    canEdit,
    colorForPeer,
    serializeCanvas,
    applySnapshotDataUrl,
    sanitizeBoard,
    applyImportedBoard,
    serializeBoard,
    loadBoardFromPayload,
  });

  Object.assign(__ctx, createBoardIo(__ctx));
  Object.assign(__ctx, createDraw(__ctx));
  Object.assign(__ctx, createHistoryUi(__ctx));
  Object.assign(__ctx, createSelectUi(__ctx));
  Object.assign(__ctx, createConnectorsUi(__ctx));
  Object.assign(__ctx, createCollab(__ctx));
  Object.assign(__ctx, createTemplatesUi(__ctx));
  Object.assign(__ctx, createToolsUi(__ctx));
  Object.assign(__ctx, createMarqueeUi(__ctx));
  Object.assign(__ctx, createArrangeUi(__ctx));
  Object.assign(__ctx, createImagesUi(__ctx));
  Object.assign(__ctx, createMinimapNotes(__ctx));
  Object.assign(__ctx, createLifecycle(__ctx));
  Object.assign(__ctx, createOpenClose(__ctx));

  // Hoisted delegates so the rest of this module and its public API can
  // keep referencing extracted sections by their original names.
  function closeWhiteboard(...a) { return __ctx.closeWhiteboard(...a); }
  function handleRemoteOp(...a) { return __ctx.handleRemoteOp(...a); }
  function handleRemoteSync(...a) { return __ctx.handleRemoteSync(...a); }
  function openWhiteboard(...a) { return __ctx.openWhiteboard(...a); }

  return {
    init,
    open: openWhiteboard,
    create: createWhiteboard,
    close: closeWhiteboard,
    handleRemoteOp,
    handleRemoteSync,
    isAvailable: isWhiteboardAvailable,
  };
})();

window.WhiteboardManager = WhiteboardManager;

export { WhiteboardManager };
