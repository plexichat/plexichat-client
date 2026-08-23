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

import { buildBoardSvg } from "./whiteboard/svg.js";
import {
  alignObjects,
  distributeObjects,
  translateObjects,
  unionBounds,
  reorderItems,
  boundsOf,
} from "./whiteboard/arrange.js";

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
    if (typeof window.escapeHtml === "function") return window.escapeHtml(text);
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
    if (artifact && artifact.my_permissions && typeof artifact.my_permissions === "object") {
      return artifact.my_permissions.can_edit === true;
    }
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return false; // fail closed: unknown user is never editable
    const myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
    const perms = me.permissions || me.server_permissions || {};
    if (typeof perms === "object" && perms["artifact.edit"]) return true;
    if (window.AppState && window.AppState.currentServer) {
      const sp = window.AppState.currentServer.permissions;
      if (sp && sp["artifact.edit"]) return true;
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

  // ---- Export / Import ----------------------------------------------------

  function exportWhiteboardPNG() {
    if (!state.canvas) return;
    var dataURL = state.canvas.toDataURL("image/png");
    var a = document.createElement("a");
    a.href = dataURL;
    var title = state.artifact && state.artifact.title ? state.artifact.title.replace(/\s+/g, "-") : "whiteboard";
    a.download = title + ".png";
    a.click();
  }

  function exportWhiteboardJPEG() {
    if (!state.canvas) return;
    var dataURL = state.canvas.toDataURL("image/jpeg", 0.92);
    var a = document.createElement("a");
    a.href = dataURL;
    var title = state.artifact && state.artifact.title ? state.artifact.title.replace(/\s+/g, "-") : "whiteboard";
    a.download = title + ".jpg";
    a.click();
  }

  function exportWhiteboardPDF() {
    if (!state.canvas) return;
    var dataURL = state.canvas.toDataURL("image/png");
    var img = new Image();
    img.onload = function () {
      var win = window.open("", "_blank");
      if (!win) return;
      var title = state.artifact && state.artifact.title ? state.artifact.title : "Whiteboard";
      win.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + escapeHtmlText(title) + "</title>");
      win.document.write("<style>@page{margin:1cm}body{margin:0;display:flex;justify-content:center;align-items:center;height:100vh;background:#fff}img{max-width:100%;max-height:100vh;object-fit:contain}</style>");
      win.document.write("</head><body><img src='" + dataURL + "'></body></html>");
      win.document.close();
      win.print();
    };
    img.src = dataURL;
  }

  function exportWhiteboardSVG() {
    if (!state.canvas) return;
    // Serialize the vector board to an editable SVG via the pure, unit-tested
    // helper in whiteboard/svg.js (coordinates coerced, colors allow-listed,
    // text XML-escaped).
    const dpr = window.devicePixelRatio || 1;
    const svg = buildBoardSvg({
      width: state.canvas.width / dpr,
      height: state.canvas.height / dpr,
      strokes: state.strokes,
      shapes: state.shapes,
      textElements: state.textElements,
      connectors: state.connectors,
      frames: state.frames,
      images: state.images,
      notes: state.notes,
    });
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const title =
      state.artifact && state.artifact.title
        ? state.artifact.title.replace(/\s+/g, "-")
        : "whiteboard";
    a.download = title + ".svg";
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function loadPlexiboardFile(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      if (typeof window.showToast === "function") {
        window.showToast("File too large (max 10MB).", "error");
      }
      return;
    }
    if (!file.name.endsWith(".plexiboard")) {
      if (typeof window.showToast === "function") {
        window.showToast("Invalid file type. Only .plexiboard files are supported.", "error");
      }
      return;
    }
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var parsed = JSON.parse(e.target.result);
        var board = sanitizeBoard(parsed);
        if (!board) throw new Error("Invalid board data");
        applyImportedBoard(board);
        if (board.canvas && board.canvas.width && board.canvas.height) {
          resizeCanvasToDisplay();
        }
        state.dirty = true;
        void persistSnapshot();
        if (typeof window.showToast === "function") {
          window.showToast("Whiteboard imported successfully.", "success");
        }
      } catch (err) {
        if (typeof window.showToast === "function") {
          window.showToast("Failed to import: " + err.message, "error");
        }
      }
    };
    reader.readAsText(file);
  }

  // ---- Drawing ----------------------------------------------------------

  // Apply the infinite-canvas viewport transform (zoom + pan) to a context.
  // Content is drawn in world coordinates; this maps world -> screen.
  function applyView(ctx) {
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const v = state.view || { zoom: 1, panX: 0, panY: 0 };
    ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  // Convert a pointer event's client coordinates to world space.
  function screenToWorld(e) {
    const rect = state.canvas.getBoundingClientRect();
    const v = state.view || { zoom: 1, panX: 0, panY: 0 };
    return {
      x: (e.clientX - rect.left - v.panX) / v.zoom,
      y: (e.clientY - rect.top - v.panY) / v.zoom,
    };
  }

  function resizeCanvasToDisplay() {
    if (!state.canvas) return;
    const rect = state.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (state.canvas.width !== w * dpr || state.canvas.height !== h * dpr) {
      // Preserve current drawing across an internal resolution change.
      const prev = serializeCanvas(state.canvas);
      state.canvas.width = w * dpr;
      state.canvas.height = h * dpr;
      applyView(state.ctx);
      if (prev) applySnapshotDataUrl(prev);
    } else {
      applyView(state.ctx);
    }
    if (state.overlay && state.overlayCtx) {
      const ow = Math.max(1, Math.floor(rect.width));
      const oh = Math.max(1, Math.floor(rect.height));
      if (state.overlay.width !== ow * dpr || state.overlay.height !== oh * dpr) {
        state.overlay.width = ow * dpr;
        state.overlay.height = oh * dpr;
      }
    }
  }

  // Keep the canvas backing-store resolution in sync with its CSS box even
  // when the box changes after the initial rAF sizing (embedded suite
  // workspaces reveal/resize the stage after mount; window resizes; toolbars
  // rewrap). Without this the canvas renders as a thin strip whose width /
  // height attributes match a stale, collapsed CSS size.
  function ensureStageResizeObserver() {
    if (typeof ResizeObserver === "undefined" || !state.canvas) return;
    const target = state.canvas.parentElement || state.canvas;
    if (!target) return;
    if (state.stageResizeObserver && state.stageResizeObserverTarget === target) return;
    if (state.stageResizeObserver) state.stageResizeObserver.disconnect();
    state.stageResizeObserver = new ResizeObserver(function () {
      // Guard: skip while the panel is display:none / not laid out (a
      // getBoundingClientRect of 0 would clobber the backing store).
      const box = target.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return;
      resizeCanvasToDisplay();
    });
    state.stageResizeObserver.observe(target);
    state.stageResizeObserverTarget = target;
  }

  function stopStageResizeObserver() {
    if (state.stageResizeObserver) {
      state.stageResizeObserver.disconnect();
      state.stageResizeObserver = null;
      state.stageResizeObserverTarget = null;
    }
  }

  // World-coordinate pointer position (screen -> world, view-aware).
  function pointerPos(e) {
    return screenToWorld(e);
  }

  function redraw() {
    replayStrokes();
    renderCursors();
    scheduleMinimap();
  }

  function updateZoomLabel() {
    const el = $(MODAL_ID + "-zoom-level");
    if (el) el.textContent = Math.round(state.view.zoom * 100) + "%";
  }

  function zoomAt(factor, cx, cy) {
    const v = state.view;
    const newZoom = Math.max(0.1, Math.min(8, v.zoom * factor));
    if (newZoom === v.zoom) return;
    // Keep the world point under the cursor fixed while zooming.
    v.panX = cx - (cx - v.panX) * (newZoom / v.zoom);
    v.panY = cy - (cy - v.panY) * (newZoom / v.zoom);
    v.zoom = newZoom;
    updateZoomLabel();
    redraw();
  }

  function panBy(dx, dy) {
    state.view.panX += dx;
    state.view.panY += dy;
    redraw();
  }

  function resetView() {
    state.view.zoom = 1;
    state.view.panX = 0;
    state.view.panY = 0;
    updateZoomLabel();
    redraw();
  }

  function onWheel(e) {
    if (state.closed || !state.canvas) return;
    e.preventDefault();
    const rect = state.canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    if (e.ctrlKey || e.metaKey) {
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(factor, cx, cy);
    } else {
      panBy(-e.deltaX, -e.deltaY);
    }
  }  function beginStroke(e) {
    if (state.readOnly || state.closed) return;
    // Middle-button drag or space-held drag pans the infinite canvas.
    if ((e.button !== undefined && e.button === 1) || state.spaceHeld) {
      state.panning = true;
      state.panStart = { x: e.clientX, y: e.clientY };
      e.preventDefault();
      return;
    }
    if (e.button !== undefined && e.button !== 0) return;
    const p = pointerPos(e);
    state.lastPointerPos = p;

    if (state.tool === "note") {
      if (e.button === undefined || e.button === 0) {
        var noteHit = hitTest(p);
        if (noteHit && noteHit.kind === "note") {
          openNotePopup(noteHit.id);
        } else {
          addNoteAt(p.x, p.y);
        }
      }
      return;
    }

    if (state.tool === "select") {
      const hit = hitTest(p);
      if (hit) {
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          toggleMultiSelect(hit);
        } else {
          selectObject(hit);
          beginDrag(e);
        }
      } else if (e.shiftKey || e.metaKey || e.ctrlKey) {
        // Shift-drag on empty space starts a marquee selection.
        state.marquee = { start: p, current: p };
      } else {
        clearSelection();
      }
      return;
    }

    if (state.tool === "connector") {
      const hit = hitTest(p);
      if (hit && hit.kind === "shape") {
        state.connectorDraft = {
          from: { shapeId: hit.id, anchor: "auto" },
          toX: p.x,
          toY: p.y,
        };
      } else {
        state.connectorDraft = {
          from: { fixed: { x: p.x, y: p.y } },
          toX: p.x,
          toY: p.y,
        };
      }
      return;
    }

    if (state.tool === "frame") {
      state.drag = {
        kind: "frame-draw",
        id: null,
        mode: "frame-draw",
        startWorld: p,
        startProps: {},
      };
      return;
    }

    state.drawing = true;
    state.currentStroke = {
      points: [p],
      color: state.color,
      width: state.lineWidth,
      actor_id: currentUserId(),
    };
    drawSegment(state.currentStroke, p, p);
    sendCursor(p);
  }

  function extendStroke(e) {
    if (state.panning && state.panStart) {
      panBy(e.clientX - state.panStart.x, e.clientY - state.panStart.y);
      state.panStart = { x: e.clientX, y: e.clientY };
      return;
    }
    const p = pointerPos(e);
    state.lastPointerPos = p;

    if (state.marquee) {
      state.marquee.current = p;
      drawMarquee();
      sendCursor(p);
      return;
    }
    if (state.drag && state.drag.mode === "frame-draw") {
      drawFrameDraft(p);
      sendCursor(p);
      return;
    }
    if (state.connectorDraft) {
      state.connectorDraft.toX = p.x;
      state.connectorDraft.toY = p.y;
      replayStrokes();
      drawConnectorDraft();
      sendCursor(p);
      return;
    }
    if (state.drag) {
      applyDrag(e);
      sendCursor(p);
      return;
    }
    if (!state.drawing || !state.currentStroke) return;
    const pts = state.currentStroke.points;
    const prev = pts[pts.length - 1];
    pts.push(p);
    drawSegment(state.currentStroke, prev, p);
    sendCursor(p);
  }

  function endStroke(e) {
    if (state.panning) {
      state.panning = false;
      state.panStart = null;
      return;
    }

    if (state.marquee) {
      finishMarquee();
      return;
    }

    if (state.drag && state.drag.mode === "frame-draw") {
      finishFrameDraft(e);
      return;
    }
    if (state.connectorDraft) {
      finishConnectorDraft(e);
      return;
    }
    if (state.drag) {
      endDrag();
      return;
    }

    if (!state.drawing || !state.currentStroke) return;
    state.drawing = false;
    const stroke = state.currentStroke;
    state.currentStroke = null;
    if (e) {
      const p = pointerPos(e);
      const pts = stroke.points;
      const prev = pts[pts.length - 1];
      if (!prev || prev.x !== p.x || prev.y !== p.y) {
        pts.push(p);
        drawSegment(stroke, prev, p);
      }
    }

    // Save to undo stack
    if (stroke && stroke.points.length > 1) {
      state.strokes.push(stroke);
      state.undoStack.push(stroke);
      state.redoStack = [];

      state.dirty = true;
      updateUndoButtons();
    }

    // Broadcast the completed freehand stroke to other subscribers.
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "stroke", {
        points: stroke.points,
        color: stroke.color,
        width: stroke.width,
        actor_id: stroke.actor_id,
      });
    }
  }

  // ---- Frame / connector draft rendering --------------------------------

  function drawFrameDraft(p) {
    if (!state.ctx || !state.drag) return;
    replayStrokes();
    var sx = state.drag.startWorld.x;
    var sy = state.drag.startWorld.y;
    state.ctx.strokeStyle = "#7b8cff";
    state.ctx.lineWidth = 2;
    state.ctx.setLineDash([8, 4]);
    state.ctx.strokeRect(Math.min(sx, p.x), Math.min(sy, p.y), Math.abs(p.x - sx), Math.abs(p.y - sy));
    state.ctx.setLineDash([]);
  }

  function drawConnectorDraft() {
    if (!state.ctx || !state.connectorDraft) return;
    var from = connectorEndpoint(state.connectorDraft.from);
    if (!from) return;
    var to = { x: state.connectorDraft.toX, y: state.connectorDraft.toY };
    state.ctx.strokeStyle = "#36c5ff";
    state.ctx.lineWidth = 2;
    state.ctx.setLineDash([6, 4]);
    state.ctx.beginPath();
    state.ctx.moveTo(from.x, from.y);
    state.ctx.bezierCurveTo((from.x + to.x) / 2, from.y, (from.x + to.x) / 2, to.y, to.x, to.y);
    state.ctx.stroke();
    state.ctx.setLineDash([]);
  }

  function finishFrameDraft(e) {
    var p = pointerPos(e);
    var sx = state.drag.startWorld.x;
    var sy = state.drag.startWorld.y;
    state.drag = null;
    var w = Math.abs(p.x - sx);
    var h = Math.abs(p.y - sy);
    if (w < 24 || h < 24) {
      replayStrokes();
      return;
    }
    var fr = {
      id: nextTemplateId("fr"),
      x: Math.min(sx, p.x),
      y: Math.min(sy, p.y),
      w: w,
      h: h,
      label: "Section " + (state.frames.length + 1),
      color: state.color,
      fill: "rgba(123,140,255,0.06)",
      childIds: [],
    };
    assignFrameChildren(fr);
    state.frames.push(fr);
    state.undoStack.push({ kind: "frame", id: fr.id });
    state.redoStack = [];
    state.dirty = true;
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
    broadcastOp("frame", { frame: fr, actor_id: currentUserId() });
  }

  function finishConnectorDraft(e) {
    var p = pointerPos(e);
    var from = state.connectorDraft.from;
    state.connectorDraft = null;
    var hit = hitTest(p);
    var to;
    if (hit && hit.kind === "shape") {
      to = { shapeId: hit.id, anchor: "auto" };
    } else {
      to = { fixed: { x: p.x, y: p.y } };
    }
    var c = {
      id: nextTemplateId("cn"),
      from: from,
      to: to,
      color: state.color,
      width: 2,
    };
    state.connectors.push(c);
    state.undoStack.push({ kind: "connector", id: c.id });
    state.redoStack = [];
    state.dirty = true;
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
    broadcastOp("connector", { connector: c, actor_id: currentUserId() });
  }

function isValidStrokeColor(color) {
     return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
   }

   function drawSegment(stroke, from, to) {
     if (!state.ctx) return;
     var color = isValidStrokeColor(stroke.color) ? stroke.color : "#e6e6e6";
     state.ctx.strokeStyle = color;
     state.ctx.lineWidth = stroke.width || 3;
     state.ctx.beginPath();
     state.ctx.moveTo(from.x, from.y);
     state.ctx.lineTo(to.x, to.y);
     state.ctx.stroke();
   }

   function drawRemoteStroke(stroke) {
     if (!state.ctx) return;
     const pts = stroke.points || [];
     if (pts.length === 0) return;
     var color = isValidStrokeColor(stroke.color) ? stroke.color : "#b78bff";
     state.ctx.strokeStyle = color;
     state.ctx.lineWidth = stroke.width || 3;
    state.ctx.beginPath();
    state.ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      state.ctx.lineTo(pts[i].x, pts[i].y);
    }
    state.ctx.stroke();
  }

  // ---- Undo / Redo ------------------------------------------------------

  function updateUndoButtons() {
    const undoBtn = $(MODAL_ID + "-undo");
    const redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = state.undoStack.length === 0 || state.readOnly;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0 || state.readOnly;
  }

  function undo() {
    if (state.readOnly || state.undoStack.length === 0) return;
    const stroke = state.undoStack.pop();
    state.redoStack.push(stroke);
    // Keep the persisted stroke list in sync so an undone stroke does not
    // resurrect after reload: the snapshot serializes ``state.strokes``, which
    // must always reflect exactly what is visible.
    const idx = state.strokes.indexOf(stroke);
    if (idx !== -1) state.strokes.splice(idx, 1);
    state.dirty = true;
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

  function redo() {
    if (state.readOnly || state.redoStack.length === 0) return;
    const stroke = state.redoStack.pop();
    state.undoStack.push(stroke);
    state.strokes.push(stroke);
    state.dirty = true;
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

function replayStrokes() {
      if (!state.ctx || !state.canvas) return;
      state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
      applyView(state.ctx);
      // Frames render behind all content; connectors render on top.
      renderFrames();
      var allStrokes = state.strokes;
      for (let i = 0; i < allStrokes.length; i++) {
        const s = allStrokes[i];
        const pts = s.points || [];
        if (pts.length === 0) continue;
        var color = isValidStrokeColor(s.color) ? s.color : "#e6e6e6";
        state.ctx.strokeStyle = color;
        state.ctx.lineWidth = s.width || 3;
       state.ctx.beginPath();
       state.ctx.moveTo(pts[0].x, pts[0].y);
       for (let j = 1; j < pts.length; j++) {
         state.ctx.lineTo(pts[j].x, pts[j].y);
       }
       state.ctx.stroke();
     }
      // Render template-library shapes and text elements above the strokes.
     renderShapes();
     renderImages();
     renderTextElements();
     renderConnectors();
     renderNotes();
   }

   function renderShapes() {
     if (!state.ctx) return;
     (state.shapes || []).forEach(function (shape) {
       var color = isValidStrokeColor(shape.color) ? shape.color : "#e6e6e6";
       state.ctx.strokeStyle = color;
       state.ctx.fillStyle = shape.fill || "transparent";
       state.ctx.lineWidth = shape.width || 3;
       var x = Number(shape.x) || 0;
       var y = Number(shape.y) || 0;
       var w = Number(shape.w) || 0;
       var h = Number(shape.h) || 0;
       switch (shape.type) {
         case "ellipse":
           state.ctx.beginPath();
           state.ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         case "arrow": {
           state.ctx.beginPath();
           state.ctx.moveTo(x, y);
           state.ctx.lineTo(x + w, y + h);
           state.ctx.stroke();
           // Arrowhead at the destination.
           var angle = Math.atan2(h, w);
           var head = Math.max(8, (shape.width || 3) * 3);
           state.ctx.beginPath();
           state.ctx.moveTo(x + w, y + h);
           state.ctx.lineTo(x + w - head * Math.cos(angle - Math.PI / 6), y + h - head * Math.sin(angle - Math.PI / 6));
           state.ctx.lineTo(x + w - head * Math.cos(angle + Math.PI / 6), y + h - head * Math.sin(angle + Math.PI / 6));
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         }
         case "line":
           state.ctx.beginPath();
           state.ctx.moveTo(x, y);
           state.ctx.lineTo(x + w, y + h);
           state.ctx.stroke();
           break;
         case "triangle":
           state.ctx.beginPath();
           state.ctx.moveTo(x + w / 2, y);
           state.ctx.lineTo(x + w, y + h);
           state.ctx.lineTo(x, y + h);
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         case "diamond":
           state.ctx.beginPath();
           state.ctx.moveTo(x + w / 2, y);
           state.ctx.lineTo(x + w, y + h / 2);
           state.ctx.lineTo(x + w / 2, y + h);
           state.ctx.lineTo(x, y + h / 2);
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         case "hexagon": {
           state.ctx.beginPath();
           const hx = w / 4;
           state.ctx.moveTo(x + hx, y);
           state.ctx.lineTo(x + w - hx, y);
           state.ctx.lineTo(x + w, y + h / 2);
           state.ctx.lineTo(x + w - hx, y + h);
           state.ctx.lineTo(x + hx, y + h);
           state.ctx.lineTo(x, y + h / 2);
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         }
         case "star": {
           state.ctx.beginPath();
           const cx = x + w / 2;
           const cy = y + h / 2;
           const outer = Math.min(w, h) / 2;
           const inner = outer * 0.45;
           for (let i = 0; i < 10; i++) {
             const r = i % 2 === 0 ? outer : inner;
             const a = -Math.PI / 2 + (i * Math.PI) / 5;
             const px = cx + r * Math.cos(a);
             const py = cy + r * Math.sin(a);
             if (i === 0) state.ctx.moveTo(px, py);
             else state.ctx.lineTo(px, py);
           }
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         }
         case "cloud": {
           state.ctx.beginPath();
           const cx = x + w / 2;
           const cy = y + h / 2;
           const r = Math.min(w, h) / 3.2;
           state.ctx.arc(cx - r * 0.9, cy + r * 0.2, r * 0.8, 0, Math.PI * 2);
           state.ctx.arc(cx, cy - r * 0.5, r * 0.9, 0, Math.PI * 2);
           state.ctx.arc(cx + r * 0.9, cy + r * 0.2, r * 0.8, 0, Math.PI * 2);
           state.ctx.arc(cx, cy + r * 0.7, r * 0.9, 0, Math.PI * 2);
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         }
         case "database": {
           // Cylinder: top ellipse + body + bottom arc.
           state.ctx.beginPath();
           state.ctx.ellipse(x + w / 2, y + Math.min(h / 4, 24), Math.max(1, w / 2), Math.min(h / 4, 24), 0, 0, Math.PI * 2);
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           state.ctx.beginPath();
           state.ctx.moveTo(x, y + Math.min(h / 4, 24));
           state.ctx.lineTo(x, y + h - Math.min(h / 4, 24));
           state.ctx.arc(x + w / 2, y + h - Math.min(h / 4, 24), w / 2, Math.PI, 0, true);
           state.ctx.lineTo(x + w, y + Math.min(h / 4, 24));
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         }
         case "document": {
           state.ctx.beginPath();
           state.ctx.moveTo(x, y);
           state.ctx.lineTo(x + w, y);
           state.ctx.lineTo(x + w, y + h);
           state.ctx.lineTo(x, y + h);
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           // Folded corner.
           state.ctx.beginPath();
           state.ctx.moveTo(x + w * 0.7, y);
           state.ctx.lineTo(x + w * 0.7, y + h * 0.3);
           state.ctx.lineTo(x + w, y + h * 0.3);
           state.ctx.stroke();
           // Text lines.
           state.ctx.strokeStyle = color;
           state.ctx.globalAlpha = 0.55;
           state.ctx.beginPath();
           state.ctx.moveTo(x + w * 0.15, y + h * 0.55);
           state.ctx.lineTo(x + w * 0.85, y + h * 0.55);
           state.ctx.moveTo(x + w * 0.15, y + h * 0.72);
           state.ctx.lineTo(x + w * 0.85, y + h * 0.72);
           state.ctx.stroke();
           state.ctx.globalAlpha = 1;
           break;
         }
         case "chevron": {
           state.ctx.beginPath();
           state.ctx.moveTo(x, y);
           state.ctx.lineTo(x + w - h / 2, y);
           state.ctx.lineTo(x + w, y + h / 2);
           state.ctx.lineTo(x + w - h / 2, y + h);
           state.ctx.lineTo(x, y + h);
           state.ctx.lineTo(x + h / 2, y + h / 2);
           state.ctx.closePath();
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
         }
         case "rect":
         default:
           state.ctx.beginPath();
           state.ctx.rect(x, y, w, h);
           if (shape.fill && shape.fill !== "transparent") state.ctx.fill();
           state.ctx.stroke();
           break;
       }
     });
   }

   function renderImages() {
     if (!state.ctx) return;
     (state.images || []).forEach(function (img) {
       if (!img.src) return;
       var x = Number(img.x) || 0;
       var y = Number(img.y) || 0;
       var w = Number(img.w) || 100;
       var h = Number(img.h) || 80;
       if (!img._el) {
         var el = new Image();
         el.src = img.src;
         img._el = el;
       }
       if (img._el && img._el.complete) {
         state.ctx.drawImage(img._el, x, y, w, h);
       }
     });
   }

   function renderNotes() {
     if (!state.ctx) return;
     (state.notes || []).forEach(function (note) {
       if (note.resolved) return;
       var x = Number(note.x) || 0;
       var y = Number(note.y) || 0;
       var color = isValidStrokeColor(note.color) ? note.color : "#ffd166";
       state.ctx.fillStyle = color;
       state.ctx.beginPath();
       state.ctx.arc(x, y, 9, 0, Math.PI * 2);
       state.ctx.fill();
       state.ctx.strokeStyle = "#0c0c12";
       state.ctx.lineWidth = 1.5;
       state.ctx.stroke();
       state.ctx.fillStyle = "#0c0c12";
       state.ctx.font = "bold 10px Inter, sans-serif";
       state.ctx.textAlign = "center";
       state.ctx.textBaseline = "middle";
       state.ctx.fillText("\u0021", x, y);
       state.ctx.textAlign = "left";
       state.ctx.textBaseline = "top";
     });
   }

   function renderTextElements() {
     if (!state.ctx) return;
     (state.textElements || []).forEach(function (el) {
       var color = isValidStrokeColor(el.color) ? el.color : "#e6e6e6";
       state.ctx.fillStyle = color;
       state.ctx.font = (el.size || 16) + "px Inter, sans-serif";
       state.ctx.textBaseline = "top";
       var x = Number(el.x) || 0;
       var y = Number(el.y) || 0;
       String(el.text || "").split("\n").forEach(function (line, i) {
         state.ctx.fillText(line, x, y + i * ((el.size || 16) + 2));
       });
     });
   }

  // ---- Object selection / move / resize ---------------------------------

  function shapeBounds(shape) {
    var x = Number(shape.x) || 0;
    var y = Number(shape.y) || 0;
    var w = Number(shape.w) || 0;
    var h = Number(shape.h) || 0;
    return { x: x, y: y, w: Math.max(0, w), h: Math.max(0, h) };
  }

  function textBounds(el) {
    var x = Number(el.x) || 0;
    var y = Number(el.y) || 0;
    var size = Number(el.size) || 16;
    var lines = String(el.text || "").split("\n");
    var maxW = 0;
    if (state.ctx) {
      state.ctx.font = size + "px Inter, sans-serif";
      lines.forEach(function (line) {
        maxW = Math.max(maxW, state.ctx.measureText(line).width);
      });
    } else {
      maxW = (lines[0] || "").length * size * 0.6;
    }
    return { x: x, y: y, w: Math.max(size * 0.6, maxW), h: Math.max(size, lines.length * (size + 2)) };
  }

  // True when a world point is inside a shape's bounding box (with padding).
  function pointInBounds(p, b, pad) {
    pad = pad || 0;
    return p.x >= b.x - pad && p.x <= b.x + b.w + pad &&
      p.y >= b.y - pad && p.y <= b.y + b.h + pad;
  }

  // Hit-test topmost selectable object at a world point.
  function hitTest(p) {
    var i;
    // Comment pins on top (click opens the note).
    for (i = state.notes.length - 1; i >= 0; i--) {
      var note = state.notes[i];
      if (!note.resolved && Math.hypot(p.x - (Number(note.x) || 0), p.y - (Number(note.y) || 0)) < 12) {
        return { kind: "note", id: note.id };
      }
    }
    // Text elements on top.
    for (i = state.textElements.length - 1; i >= 0; i--) {
      var el = state.textElements[i];
      if (pointInBounds(p, textBounds(el), 4)) return { kind: "text", id: el.id };
    }
    // Images next.
    for (i = state.images.length - 1; i >= 0; i--) {
      var im = state.images[i];
      if (pointInBounds(p, { x: im.x, y: im.y, w: im.w, h: im.h }, 4)) return { kind: "image", id: im.id };
    }
    // Shapes next.
    for (i = state.shapes.length - 1; i >= 0; i--) {
      var shape = state.shapes[i];
      if (pointInBounds(p, shapeBounds(shape), 4)) return { kind: "shape", id: shape.id };
    }
    // Connectors: within 6px of either end.
    for (i = state.connectors.length - 1; i >= 0; i--) {
      var c = state.connectors[i];
      var a = connectorEndpoint(c.from);
      var b = connectorEndpoint(c.to);
      if (!a || !b) continue;
      if (Math.hypot(p.x - a.x, p.y - a.y) < 8 || Math.hypot(p.x - b.x, p.y - b.y) < 8) {
        return { kind: "connector", id: c.id };
      }
    }
    // Frames (only if they don't contain another selected object).
    for (i = state.frames.length - 1; i >= 0; i--) {
      var fr = state.frames[i];
      if (pointInBounds(p, { x: fr.x, y: fr.y, w: fr.w, h: fr.h }, 0)) {
        return { kind: "frame", id: fr.id };
      }
    }
    return null;
  }

  function selectionBounds(sel) {
    if (!sel) return null;
    if (sel.kind === "shape") {
      var s = state.shapes.find(function (x) { return x.id === sel.id; });
      return s ? shapeBounds(s) : null;
    }
    if (sel.kind === "text") {
      var t = state.textElements.find(function (x) { return x.id === sel.id; });
      return t ? textBounds(t) : null;
    }
    if (sel.kind === "frame") {
      var f = state.frames.find(function (x) { return x.id === sel.id; });
      return f ? { x: f.x, y: f.y, w: f.w, h: f.h } : null;
    }
    if (sel.kind === "image") {
      var im = state.images.find(function (x) { return x.id === sel.id; });
      return im ? { x: Number(im.x) || 0, y: Number(im.y) || 0, w: Number(im.w) || 0, h: Number(im.h) || 0 } : null;
    }
    if (sel.kind === "connector") {
      var c = state.connectors.find(function (x) { return x.id === sel.id; });
      var a = c ? connectorEndpoint(c.from) : null;
      var b = c ? connectorEndpoint(c.to) : null;
      if (!a || !b) return null;
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    }
    return null;
  }

  function renderSelection() {
    if (!state.overlayCtx || !state.overlay) return;
    var octx = state.overlayCtx;
    octx.clearRect(0, 0, state.overlay.width, state.overlay.height);
    applyView(octx);
    renderCursors();
    // Multi-selection: draw a box around each member plus a union box.
    if (state.multiSelection.length > 0) {
      octx.strokeStyle = "#36c5ff";
      octx.lineWidth = 1 / (state.view.zoom || 1);
      state.multiSelection.forEach(function (sel) {
        var mb = selectionBounds(sel);
        if (!mb) return;
        octx.strokeRect(mb.x, mb.y, mb.w, mb.h);
      });
      var members = state.multiSelection
        .map(function (sel) { return selectionBounds(sel); })
        .filter(Boolean);
      var ub = unionBounds(members);
      if (ub) {
        octx.setLineDash([6 / (state.view.zoom || 1), 4 / (state.view.zoom || 1)]);
        octx.strokeRect(ub.x, ub.y, ub.w, ub.h);
        octx.setLineDash([]);
      }
      return;
    }
    var b = selectionBounds(state.selection);
    if (!b) return;
    octx.strokeStyle = "#36c5ff";
    octx.lineWidth = 1.5 / (state.view.zoom || 1);
    octx.setLineDash([6 / (state.view.zoom || 1), 4 / (state.view.zoom || 1)]);
    octx.strokeRect(b.x, b.y, b.w, b.h);
    octx.setLineDash([]);
    // Resize handles (only for shapes/frames/images; text resizes via font size).
    if (state.selection && (state.selection.kind === "shape" || state.selection.kind === "frame" || state.selection.kind === "image")) {
      var hs = 8 / (state.view.zoom || 1);
      var handles = [
        [b.x, b.y], [b.x + b.w / 2, b.y], [b.x + b.w, b.y],
        [b.x, b.y + b.h / 2], [b.x + b.w, b.y + b.h / 2],
        [b.x, b.y + b.h], [b.x + b.w / 2, b.y + b.h], [b.x + b.w, b.y + b.h],
      ];
      octx.fillStyle = "#36c5ff";
      handles.forEach(function (h) {
        octx.fillRect(h[0] - hs / 2, h[1] - hs / 2, hs, hs);
      });
    }
  }

  function selectObject(sel) {
    state.selection = sel;
    state.tool = "select";
    updateToolButtons();
    renderSelection();
  }

  function clearSelection() {
    state.selection = null;
    renderSelection();
  }

  function resizeHandleAt(p, b) {
    var hs = 10 / (state.view.zoom || 1);
    var handles = [
      ["nw", b.x, b.y], ["n", b.x + b.w / 2, b.y], ["ne", b.x + b.w, b.y],
      ["w", b.x, b.y + b.h / 2], ["e", b.x + b.w, b.y + b.h / 2],
      ["sw", b.x, b.y + b.h], ["s", b.x + b.w / 2, b.y + b.h], ["se", b.x + b.w, b.y + b.h],
    ];
    for (var i = 0; i < handles.length; i++) {
      if (Math.hypot(p.x - handles[i][1], p.y - handles[i][2]) <= hs) return handles[i][0];
    }
    return null;
  }

  function beginDrag(e) {
    var p = pointerPos(e);
    var handle = null;
    var b = selectionBounds(state.selection);
    if (b && state.selection && (state.selection.kind === "shape" || state.selection.kind === "frame" || state.selection.kind === "image")) {
      handle = resizeHandleAt(p, b);
    }
    var startProps = { x: b ? b.x : 0, y: b ? b.y : 0, w: b ? b.w : 0, h: b ? b.h : 0 };
    // For text, resize via font size: capture the original size.
    if (state.selection && state.selection.kind === "text") {
      var t = state.textElements.find(function (x) { return x.id === state.selection.id; });
      startProps.size = t ? Number(t.size) || 16 : 16;
    }
    state.drag = {
      kind: state.selection && state.selection.kind,
      id: state.selection && state.selection.id,
      mode: handle ? "resize" : "move",
      handle: handle,
      startWorld: p,
      startProps: startProps,
    };
  }

  function applyDrag(e) {
    if (!state.drag || !state.selection) return;
    var p = pointerPos(e);
    var dx = p.x - state.drag.startWorld.x;
    var dy = p.y - state.drag.startWorld.y;
    var sp = state.drag.startProps;
    if (state.drag.kind === "shape") {
      var shape = state.shapes.find(function (x) { return x.id === state.drag.id; });
      if (!shape) return;
      if (state.drag.mode === "resize") {
        applyShapeResize(shape, state.drag.handle, sp, dx, dy);
      } else {
        // Group-aware move: translate every member of the group together.
        var members = groupMembersOf(shape.id);
        if (members.length > 1) {
          moveGroupMembers(members, dx, dy);
        } else {
          shape.x = sp.x + dx;
          shape.y = sp.y + dy;
          moveAttachedConnectors(shape.id);
        }
      }
    } else if (state.drag.kind === "text") {
      var t = state.textElements.find(function (x) { return x.id === state.drag.id; });
      if (!t) return;
      var tMembers = groupMembersOf(t.id);
      if (tMembers.length > 1 && state.drag.mode !== "resize") {
        moveGroupMembers(tMembers, dx, dy);
      } else {
        t.x = sp.x + dx;
        t.y = sp.y + dy;
        if (state.drag.mode === "resize") {
          t.size = Math.max(6, sp.size + Math.round((dx + dy) / 2));
        }
      }
    } else if (state.drag.kind === "image") {
      var im = state.images.find(function (x) { return x.id === state.drag.id; });
      if (!im) return;
      if (state.drag.mode === "resize") {
        var imin = 16;
        switch (state.drag.handle) {
          case "nw": im.x = sp.x + dx; im.y = sp.y + dy; im.w = Math.max(imin, sp.w - dx); im.h = Math.max(imin, sp.h - dy); break;
          case "ne": im.y = sp.y + dy; im.w = Math.max(imin, sp.w + dx); im.h = Math.max(imin, sp.h - dy); break;
          case "sw": im.x = sp.x + dx; im.w = Math.max(imin, sp.w - dx); im.h = Math.max(imin, sp.h + dy); break;
          case "se": im.w = Math.max(imin, sp.w + dx); im.h = Math.max(imin, sp.h + dy); break;
          case "n": im.y = sp.y + dy; im.h = Math.max(imin, sp.h - dy); break;
          case "s": im.h = Math.max(imin, sp.h + dy); break;
          case "w": im.x = sp.x + dx; im.w = Math.max(imin, sp.w - dx); break;
          case "e": im.w = Math.max(imin, sp.w + dx); break;
        }
      } else {
        im.x = sp.x + dx;
        im.y = sp.y + dy;
      }
    } else if (state.drag.kind === "frame") {
      var fr = state.frames.find(function (x) { return x.id === state.drag.id; });
      if (!fr) return;
      if (state.drag.mode === "resize") {
        applyFrameResize(fr, state.drag.handle, sp, dx, dy);
      } else {
        var fdx = sp.x + dx - fr.x;
        var fdy = sp.y + dy - fr.y;
        fr.x = sp.x + dx;
        fr.y = sp.y + dy;
        moveFrameChildren(fr, fdx, fdy);
      }
    } else if (state.drag.kind === "connector") {
      // Dragging a connector endpoint re-attaches it.
      var c = state.connectors.find(function (x) { return x.id === state.drag.id; });
      if (!c) return;
      var hit = hitTest(p);
      if (hit && hit.kind === "shape") c.to = { shapeId: hit.id, anchor: "auto" };
      else c.to = { fixed: { x: p.x, y: p.y } };
    }
    state.dirty = true;
    replayStrokes();
    renderSelection();
  }

  // Translate every object whose id is in the group member set.
  function moveGroupMembers(ids, dx, dy) {
    var idSet = new Set(ids.map(String));
    state.shapes.forEach(function (s) {
      if (idSet.has(String(s.id))) { s.x = Number(s.x || 0) + dx; s.y = Number(s.y || 0) + dy; }
    });
    state.textElements.forEach(function (t) {
      if (idSet.has(String(t.id))) { t.x = Number(t.x || 0) + dx; t.y = Number(t.y || 0) + dy; }
    });
    state.images.forEach(function (im) {
      if (idSet.has(String(im.id))) { im.x = Number(im.x || 0) + dx; im.y = Number(im.y || 0) + dy; }
    });
    ids.forEach(function (id) { moveAttachedConnectors(id); });
  }

  function endDrag() {
    if (!state.drag) return;
    var kind = state.drag.kind;
    var id = state.drag.id;
    state.drag = null;
    state.dirty = true;
    renderSelection();
    void persistSnapshot();
    broadcastMutation(kind, id);
  }

  function applyShapeResize(shape, handle, sp, dx, dy) {
    var min = 8;
    switch (handle) {
      case "nw": shape.x = sp.x + dx; shape.y = sp.y + dy; shape.w = Math.max(min, sp.w - dx); shape.h = Math.max(min, sp.h - dy); break;
      case "n": shape.y = sp.y + dy; shape.h = Math.max(min, sp.h - dy); break;
      case "ne": shape.y = sp.y + dy; shape.w = Math.max(min, sp.w + dx); shape.h = Math.max(min, sp.h - dy); break;
      case "w": shape.x = sp.x + dx; shape.w = Math.max(min, sp.w - dx); break;
      case "e": shape.w = Math.max(min, sp.w + dx); break;
      case "sw": shape.x = sp.x + dx; shape.w = Math.max(min, sp.w - dx); shape.h = Math.max(min, sp.h + dy); break;
      case "s": shape.h = Math.max(min, sp.h + dy); break;
      case "se": shape.w = Math.max(min, sp.w + dx); shape.h = Math.max(min, sp.h + dy); break;
    }
    moveAttachedConnectors(shape.id);
  }

  function applyFrameResize(fr, handle, sp, dx, dy) {
    var min = 40;
    switch (handle) {
      case "nw": fr.x = sp.x + dx; fr.y = sp.y + dy; fr.w = Math.max(min, sp.w - dx); fr.h = Math.max(min, sp.h - dy); break;
      case "n": fr.y = sp.y + dy; fr.h = Math.max(min, sp.h - dy); break;
      case "ne": fr.y = sp.y + dy; fr.w = Math.max(min, sp.w + dx); fr.h = Math.max(min, sp.h - dy); break;
      case "w": fr.x = sp.x + dx; fr.w = Math.max(min, sp.w - dx); break;
      case "e": fr.w = Math.max(min, sp.w + dx); break;
      case "sw": fr.x = sp.x + dx; fr.w = Math.max(min, sp.w - dx); fr.h = Math.max(min, sp.h + dy); break;
      case "s": fr.h = Math.max(min, sp.h + dy); break;
      case "se": fr.w = Math.max(min, sp.w + dx); fr.h = Math.max(min, sp.h + dy); break;
    }
  }

  // ---- Connectors (edge-anchored, auto-routed) --------------------------

  function shapeById(id) {
    return state.shapes.find(function (s) { return s.id === id; }) || null;
  }

  // Resolve a connector endpoint to world coordinates using edge anchors.
  function connectorEndpoint(end) {
    if (!end) return null;
    if (end.fixed) return { x: Number(end.fixed.x) || 0, y: Number(end.fixed.y) || 0 };
    if (end.shapeId) {
      var shape = shapeById(end.shapeId);
      if (!shape) return end.fixed ? { x: end.fixed.x, y: end.fixed.y } : null;
      var b = shapeBounds(shape);
      var anchor = end.anchor || "auto";
      var cx = b.x + b.w / 2;
      var cy = b.y + b.h / 2;
      if (anchor === "left") return { x: b.x, y: cy };
      if (anchor === "right") return { x: b.x + b.w, y: cy };
      if (anchor === "top") return { x: cx, y: b.y };
      if (anchor === "bottom") return { x: cx, y: b.y + b.h };
      // auto: pick the side nearest the other endpoint (recomputed in render).
      return { x: cx, y: cy, shape: shape };
    }
    return null;
  }

  function connectorEndpoints(c) {
    var from = connectorEndpoint(c.from);
    var to = connectorEndpoint(c.to);
    if (!from || !to) return null;
    // Auto-anchor: choose the nearest edge of each shape to the opposite end.
    if (from.shape && to.shape) {
      from = autoAnchor(from.shape, to, from);
      to = autoAnchor(to.shape, from, to);
    } else if (from.shape) {
      from = autoAnchor(from.shape, to, from);
    } else if (to.shape) {
      to = autoAnchor(to.shape, from, to);
    }
    return { from: from, to: to };
  }

  function autoAnchor(shape, other, fallback) {
    var b = shapeBounds(shape);
    var cx = b.x + b.w / 2;
    var cy = b.y + b.h / 2;
    // Project the other point onto each edge; pick the closest distance.
    var candidates = [
      { x: cx, y: b.y },
      { x: cx, y: b.y + b.h },
      { x: b.x, y: cy },
      { x: b.x + b.w, y: cy },
    ];
    var best = candidates[0];
    var bestD = Infinity;
    candidates.forEach(function (cand) {
      var d = Math.hypot(cand.x - other.x, cand.y - other.y);
      if (d < bestD) { bestD = d; best = cand; }
    });
    return { x: best.x, y: best.y };
  }

  function renderConnectors() {
    if (!state.ctx) return;
    (state.connectors || []).forEach(function (c) {
      var ends = connectorEndpoints(c);
      if (!ends) return;
      var color = isValidStrokeColor(c.color) ? c.color : "#36c5ff";
      state.ctx.strokeStyle = color;
      state.ctx.fillStyle = color;
      state.ctx.lineWidth = (c.width || 2);
      state.ctx.beginPath();
      state.ctx.moveTo(ends.from.x, ends.from.y);
      // Curved (bezier) connector for a modern, auto-routed look.
      var mx = (ends.from.x + ends.to.x) / 2;
      state.ctx.bezierCurveTo(mx, ends.from.y, mx, ends.to.y, ends.to.x, ends.to.y);
      state.ctx.stroke();
      // Arrowhead at the destination.
      var angle = Math.atan2(ends.to.y - ends.from.y, ends.to.x - ends.from.x);
      var head = Math.max(6, (c.width || 2) * 3);
      state.ctx.beginPath();
      state.ctx.moveTo(ends.to.x, ends.to.y);
      state.ctx.lineTo(ends.to.x - head * Math.cos(angle - Math.PI / 6), ends.to.y - head * Math.sin(angle - Math.PI / 6));
      state.ctx.lineTo(ends.to.x - head * Math.cos(angle + Math.PI / 6), ends.to.y - head * Math.sin(angle + Math.PI / 6));
      state.ctx.closePath();
      state.ctx.fill();
    });
  }

  function moveAttachedConnectors(shapeId) {
    // Connectors are edge-anchored and recomputed on every render, so moving a
    // shape automatically re-routes attached connectors. No-op kept explicit.
  }

  // ---- Frames / sections ------------------------------------------------

  function renderFrames() {
    if (!state.ctx) return;
    (state.frames || []).forEach(function (fr) {
      var color = isValidStrokeColor(fr.color) ? fr.color : "#7b8cff";
      state.ctx.fillStyle = fr.fill || "rgba(123,140,255,0.06)";
      state.ctx.strokeStyle = color;
      state.ctx.lineWidth = 2;
      state.ctx.fillRect(fr.x, fr.y, fr.w, fr.h);
      state.ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
      // Frame label at the top-left corner.
      var label = String(fr.label || "Section");
      state.ctx.font = "12px Inter, sans-serif";
      var tw = state.ctx.measureText(label).width;
      state.ctx.fillStyle = color;
      state.ctx.fillRect(fr.x, fr.y - 16, tw + 12, 16);
      state.ctx.fillStyle = "#0c0c12";
      state.ctx.textBaseline = "middle";
      state.ctx.fillText(label, fr.x + 6, fr.y - 8);
      state.ctx.textBaseline = "top";
    });
  }

  function moveFrameChildren(fr, dx, dy) {
    var ids = fr.childIds || [];
    state.shapes.forEach(function (s) {
      if (ids.indexOf(s.id) !== -1) { s.x = Number(s.x || 0) + dx; s.y = Number(s.y || 0) + dy; }
    });
    state.textElements.forEach(function (t) {
      if (ids.indexOf(t.id) !== -1) { t.x = Number(t.x || 0) + dx; t.y = Number(t.y || 0) + dy; }
    });
  }

  function shapeCenterInFrame(shape, fr) {
    var b = shapeBounds(shape);
    var cx = b.x + b.w / 2;
    var cy = b.y + b.h / 2;
    return cx >= fr.x && cx <= fr.x + fr.w && cy >= fr.y && cy <= fr.y + fr.h;
  }

  function assignFrameChildren(fr) {
    fr.childIds = [];
    state.shapes.forEach(function (s) {
      if (shapeCenterInFrame(s, fr)) fr.childIds.push(s.id);
    });
    state.textElements.forEach(function (t) {
      var b = textBounds(t);
      var cx = b.x + b.w / 2;
      var cy = b.y + b.h / 2;
      if (cx >= fr.x && cx <= fr.x + fr.w && cy >= fr.y && cy <= fr.y + fr.h) fr.childIds.push(t.id);
    });
  }

  // ---- Live cursors ------------------------------------------------------

  function sendCursor(pos) {
    const now = Date.now();
    if (now - state.lastCursorSent < CURSOR_THROTTLE_MS) return;
    state.lastCursorSent = now;
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "cursor", {
        x: pos.x,
        y: pos.y,
        color: state.color,
        name: currentUserName(),
        actor_id: currentUserId(),
      });
    }
  }

  function applyRemoteCursor(op) {
    const actorId = op.actor_id == null
      ? op.user_id
      : op.actor_id;
    if (actorId == null) return;
    state.peers.set(actorId, {
      x: op.x,
      y: op.y,
      color: op.color || colorForPeer(actorId),
      name: op.name || ("User " + actorId),
      ts: Date.now(),
    });
    renderCursors();
  }

  function renderCursors() {
    if (!state.overlayCtx || !state.overlay) return;
    const octx = state.overlayCtx;
    octx.clearRect(0, 0, state.overlay.width, state.overlay.height);
    applyView(octx);
    const now = Date.now();
    const stale = [];
    state.peers.forEach((peer, id) => {
      if (now - peer.ts > MAX_CURSORS_AGE_MS) {
        stale.push(id);
        return;
      }
      octx.fillStyle = peer.color;
      octx.beginPath();
      octx.arc(peer.x, peer.y, 4, 0, Math.PI * 2);
      octx.fill();
      octx.fillStyle = peer.color;
      octx.font = "11px Inter, sans-serif";
      const label = peer.name;
      const tw = octx.measureText(label).width;
      octx.fillRect(peer.x + 6, peer.y - 16, tw + 8, 14);
      octx.fillStyle = "#0c0c12";
      octx.fillText(label, peer.x + 10, peer.y - 5);
    });
    stale.forEach((id) => state.peers.delete(id));
  }

  function startCursorReaper() {
    if (state.cursorTimer) clearInterval(state.cursorTimer);
    state.cursorTimer = setInterval(renderCursors, 1000);
  }

  // ---- Snapshot persistence ---------------------------------------------

  async function persistSnapshot() {
    if (state.readOnly || !state.artifactId || state.closed) return;
    // Skip when nothing changed since the last flush: serializing the canvas
    // to a full PNG data URL and uploading it is expensive, so idle boards
    // must not re-upload an identical snapshot every interval.
    if (!state.dirty) return;
    const boardData = serializeBoard(state.artifact);
    if (!boardData) return;
    const payload = Object.assign(
      {},
      (state.artifact && state.artifact.payload) || {},
      { board: boardData },
    );
    if (typeof window.PlexiAPI !== "undefined" &&
        typeof window.PlexiAPI.updateArtifact === "function") {
      const res = await window.PlexiAPI.updateArtifact(state.artifactId, {
        payload: payload,
      });
      if (res && res.error) {
        if (typeof window.showToast === "function") {
          window.showToast(
            "Whiteboard save failed: " + (res.error.message || "error"),
            "error",
          );
        }
        return;
      }
      if (state.artifact) state.artifact.payload = payload;
    }
    state.dirty = false;
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(() => void persistSnapshot(), SNAPSHOT_INTERVAL_MS);
  }

  // ---- Remote op application --------------------------------------------

  // Send a whiteboard op to other subscribers (single, shared helper).
  function broadcastOp(opType, payload) {
    if (state.readOnly) return;
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, opType, payload);
    }
  }

  // After a local move/resize/edit, push the object's final state to peers.
  function broadcastMutation(kind, id) {
    if (!id || state.readOnly) return;
    if (kind === "shape") {
      var s = shapeById(id);
      if (s) broadcastOp("shape_update", { shape: s, actor_id: currentUserId() });
    } else if (kind === "text") {
      var t = state.textElements.find(function (x) { return x.id === id; });
      if (t) broadcastOp("text_update", { text: t, actor_id: currentUserId() });
    } else if (kind === "frame") {
      var f = state.frames.find(function (x) { return x.id === id; });
      if (f) broadcastOp("frame_update", { frame: f, actor_id: currentUserId() });
    } else if (kind === "connector") {
      var c = state.connectors.find(function (x) { return x.id === id; });
      if (c) broadcastOp("connector_update", { connector: c, actor_id: currentUserId() });
    }
  }

  function applyRemoteShapeUpdate(op) {
    if (!op.shape || !op.shape.id) return;
    var existing = shapeById(op.shape.id);
    if (existing) Object.assign(existing, op.shape);
    else state.shapes.push(op.shape);
    replayStrokes();
  }

  function applyRemoteTextUpdate(op) {
    if (!op.text || !op.text.id) return;
    var existing = state.textElements.find(function (x) { return x.id === op.text.id; });
    if (existing) Object.assign(existing, op.text);
    else state.textElements.push(op.text);
    replayStrokes();
  }

  function applyRemoteConnector(op) {
    if (!op.connector || !op.connector.id) return;
    var existing = state.connectors.find(function (x) { return x.id === op.connector.id; });
    if (existing) Object.assign(existing, op.connector);
    else state.connectors.push(op.connector);
    replayStrokes();
  }

  function applyRemoteFrame(op) {
    if (!op.frame || !op.frame.id) return;
    var existing = state.frames.find(function (x) { return x.id === op.frame.id; });
    if (existing) Object.assign(existing, op.frame);
    else state.frames.push(op.frame);
    replayStrokes();
  }

  function applyRemoteDelete(op) {
    if (!op.id) return;
    state.shapes = state.shapes.filter(function (s) { return s.id !== op.id; });
    state.textElements = state.textElements.filter(function (t) { return t.id !== op.id; });
    state.connectors = state.connectors.filter(function (c) { return c.id !== op.id; });
    state.frames = state.frames.filter(function (f) { return f.id !== op.id; });
    state.images = state.images.filter(function (im) { return im.id !== op.id; });
    state.notes = state.notes.filter(function (n) { return n.id !== op.id; });
    state.groups = state.groups.filter(function (g) { return g.childIds.indexOf(op.id) === -1; });
    replayStrokes();
  }

  function handleRemoteOp(artifactId, actorId, op) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!op || !op.op_type) return;
    if (op.op_type === "stroke") {
      drawRemoteStroke(op);
      if (op.points && op.points.length > 1) {
        var remoteStroke = {
          points: op.points,
          color: op.color,
          width: op.width,
          actor_id: op.actor_id || actorId,
        };
        state.strokes.push(remoteStroke);
      }
    } else if (op.op_type === "cursor") {
      applyRemoteCursor(op);
    } else if (op.op_type === "presence") {
      applyRemotePresence(actorId, op);
    } else if (op.op_type === "presence_leave") {
      var leaveId = op.actor_id != null ? op.actor_id : actorId;
      state.participants.delete(String(leaveId));
      renderParticipants();
    } else if (op.op_type === "template") {
      applyRemoteTemplate(op);
    } else if (op.op_type === "shape_update") {
      applyRemoteShapeUpdate(op);
    } else if (op.op_type === "text_update") {
      applyRemoteTextUpdate(op);
    } else if (op.op_type === "connector") {
      applyRemoteConnector(op);
    } else if (op.op_type === "connector_update") {
      applyRemoteConnector(op);
    } else if (op.op_type === "frame") {
      applyRemoteFrame(op);
    } else if (op.op_type === "frame_update") {
      applyRemoteFrame(op);
    } else if (op.op_type === "image") {
      applyRemoteImage(op);
    } else if (op.op_type === "note") {
      applyRemoteNote(op);
    } else if (op.op_type === "groups") {
      if (Array.isArray(op.groups)) {
        state.groups = op.groups.slice(0, 500);
        replayStrokes();
      }
    } else if (op.op_type === "delete") {
      applyRemoteDelete(op);
    }
  }

  function handleRemoteSync(artifactId, snapshot) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!snapshot) return;
    if (snapshot.payload && snapshot.payload.board) {
      loadBoardFromPayload({ payload: snapshot.payload });
      if (state.artifact) state.artifact.payload = snapshot.payload;
    } else if (snapshot.payload && snapshot.payload.snapshot) {
      applySnapshotDataUrl(snapshot.payload.snapshot);
      if (state.artifact) state.artifact.payload = snapshot.payload;
    } else if (typeof snapshot.snapshot === "string") {
      applySnapshotDataUrl(snapshot.snapshot);
    }
  }

  // ---- Presence roster ---------------------------------------------------

  function applyRemotePresence(actorId, op) {
    var id = String(op.actor_id != null ? op.actor_id : actorId);
    state.participants.set(id, {
      name: op.name || ("User " + id),
      color: op.color || colorForPeer(id),
      ts: Date.now(),
    });
    renderParticipants();
  }

  function renderParticipants() {
    var host = $(MODAL_ID + "-participants");
    if (!host) return;
    // Drop participants that haven't announced or moved a cursor recently.
    var now = Date.now();
    var stale = [];
    state.participants.forEach(function (p, id) {
      if (now - p.ts > MAX_CURSORS_AGE_MS) stale.push(id);
    });
    stale.forEach(function (id) { state.participants.delete(id); });
    host.innerHTML = "";
    state.participants.forEach(function (p) {
      var chip = document.createElement("span");
      chip.className = "whiteboard-participant";
      chip.title = p.name;
      var dot = document.createElement("span");
      dot.className = "whiteboard-participant-dot";
      dot.style.background = p.color;
      chip.appendChild(dot);
      chip.appendChild(document.createTextNode(" " + p.name));
      host.appendChild(chip);
    });
  }

  function announcePresence() {
    if (state.readOnly || !state.artifactId) return;
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      var id = currentUserId();
      window.WebSocketManager.sendArtifactOp(state.artifactId, "presence", {
        name: currentUserName(),
        color: colorForPeer(id),
        actor_id: id,
      });
    }
  }

  function leavePresence() {
    if (!state.artifactId) return;
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "presence_leave", {
        actor_id: currentUserId(),
      });
    }
  }

  // ---- Template library --------------------------------------------------

  let templateSeq = 0;

  function nextTemplateId(prefix) {
    templateSeq += 1;
    return (prefix || "el") + "-" + Date.now() + "-" + templateSeq;
  }

  const TEMPLATES = [
    { id: "sticky", label: "Sticky note", icon: "ph-note-blank" },
    { id: "rect", label: "Rectangle", icon: "ph-square" },
    { id: "ellipse", label: "Ellipse", icon: "ph-circle" },
    { id: "triangle", label: "Triangle", icon: "ph-triangle" },
    { id: "diamond", label: "Diamond", icon: "ph-gem" },
    { id: "hexagon", label: "Hexagon", icon: "ph-hexagon" },
    { id: "star", label: "Star", icon: "ph-star" },
    { id: "cloud", label: "Cloud", icon: "ph-cloud" },
    { id: "database", label: "Database", icon: "ph-database" },
    { id: "document", label: "Document", icon: "ph-file-text" },
    { id: "chevron", label: "Chevron", icon: "ph-caret-right" },
    { id: "arrow", label: "Arrow", icon: "ph-arrow-right" },
    { id: "line", label: "Line", icon: "ph-minus" },
    { id: "text", label: "Text", icon: "ph-text-t" },
    { id: "flow", label: "Flow start", icon: "ph-flower" },
    { id: "flow-decision", label: "Flow decision", icon: "ph-git-branch" },
    { id: "flow-process", label: "Flow process", icon: "ph-rectangle" },
  ];

  function buildTemplateElements(templateId, x, y) {
    var color = state.color || "#e6e6e6";
    switch (templateId) {
      case "sticky":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "rect", x: x, y: y, w: 140, h: 110, color: "#ffd166", fill: "rgba(255,209,102,0.85)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 12, y: y + 12, text: "New note", color: "#3a2f0a", size: 15 },
          ],
        };
      case "ellipse":
        return { shapes: [{ id: nextTemplateId("sh"), type: "ellipse", x: x, y: y, w: 160, h: 100, color: color, width: 3 }], text: [] };
      case "arrow":
        return { shapes: [{ id: nextTemplateId("sh"), type: "arrow", x: x, y: y, w: 160, h: 0, color: color, fill: color, width: 3 }], text: [] };
      case "line":
        return { shapes: [{ id: nextTemplateId("sh"), type: "line", x: x, y: y, w: 160, h: 60, color: color, width: 3 }], text: [] };
      case "text":
        return { shapes: [], text: [{ id: nextTemplateId("tx"), x: x, y: y, text: "Text", color: color, size: 20 }] };
      case "flow":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "ellipse", x: x, y: y, w: 130, h: 60, color: "#29d99b", fill: "rgba(41,217,155,0.15)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 28, y: y + 18, text: "Start", color: "#e6e6f0", size: 15 },
          ],
        };
      case "flow-decision":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "diamond", x: x, y: y, w: 150, h: 90, color: "#ffd166", fill: "rgba(255,209,102,0.15)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 52, y: y + 36, text: "Decision?", color: "#e6e6f0", size: 14 },
          ],
        };
      case "flow-process":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "rect", x: x, y: y, w: 150, h: 70, color: "#36c5ff", fill: "rgba(54,197,255,0.12)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 18, y: y + 26, text: "Process", color: "#e6e6f0", size: 14 },
          ],
        };
      case "triangle":
        return { shapes: [{ id: nextTemplateId("sh"), type: "triangle", x: x, y: y, w: 140, h: 120, color: color, width: 3 }], text: [] };
      case "diamond":
        return { shapes: [{ id: nextTemplateId("sh"), type: "diamond", x: x, y: y, w: 150, h: 90, color: color, width: 3 }], text: [] };
      case "hexagon":
        return { shapes: [{ id: nextTemplateId("sh"), type: "hexagon", x: x, y: y, w: 150, h: 110, color: color, width: 3 }], text: [] };
      case "star":
        return { shapes: [{ id: nextTemplateId("sh"), type: "star", x: x, y: y, w: 120, h: 120, color: color, width: 3 }], text: [] };
      case "cloud":
        return { shapes: [{ id: nextTemplateId("sh"), type: "cloud", x: x, y: y, w: 170, h: 110, color: color, fill: "rgba(230,230,230,0.08)", width: 3 }], text: [] };
      case "database":
        return { shapes: [{ id: nextTemplateId("sh"), type: "database", x: x, y: y, w: 130, h: 110, color: color, fill: "rgba(230,230,230,0.08)", width: 3 }], text: [] };
      case "document":
        return { shapes: [{ id: nextTemplateId("sh"), type: "document", x: x, y: y, w: 120, h: 150, color: color, fill: "rgba(230,230,230,0.08)", width: 3 }], text: [] };
      case "chevron":
        return { shapes: [{ id: nextTemplateId("sh"), type: "chevron", x: x, y: y, w: 150, h: 90, color: color, width: 3 }], text: [] };
      case "rect":
      default:
        return { shapes: [{ id: nextTemplateId("sh"), type: "rect", x: x, y: y, w: 160, h: 100, color: color, width: 3 }], text: [] };
    }
  }

  function insertTemplate(templateId) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") {
        window.showToast("This whiteboard is read-only.", "info");
      }
      return;
    }
    var canvas = state.canvas;
    var width = canvas ? (canvas.width / (window.devicePixelRatio || 1)) : 800;
    var height = canvas ? (canvas.height / (window.devicePixelRatio || 1)) : 600;
    var offset = (state.shapes.length + state.textElements.length) * 24;
    var x = Math.max(24, width / 2 - 80 + offset);
    var y = Math.max(24, height / 2 - 60 + offset);
    var built = buildTemplateElements(templateId, x, y);
    (built.shapes || []).forEach(function (s) { state.shapes.push(s); });
    (built.text || []).forEach(function (t) { state.textElements.push(t); });
    state.dirty = true;
    replayStrokes();
    closeTemplates();
    // Broadcast so peers render the same elements in real time.
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "template", {
        shapes: built.shapes || [],
        text_elements: built.text || [],
        actor_id: currentUserId(),
      });
    }
    void persistSnapshot();
  }

  function applyRemoteTemplate(op) {
    (op.shapes || []).forEach(function (s) { state.shapes.push(s); });
    (op.text_elements || []).forEach(function (t) { state.textElements.push(t); });
    replayStrokes();
  }

  function toggleTemplates() {
    if (state.templatesOpen) {
      closeTemplates();
      return;
    }
    closeTemplates();
    state.templatesOpen = true;
    var panel = document.createElement("div");
    panel.id = MODAL_ID + "-templates";
    panel.className = "whiteboard-templates";
    TEMPLATES.forEach(function (tpl) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "whiteboard-template-btn";
      btn.innerHTML = '<i class="ph ' + tpl.icon + '"></i><span>' + tpl.label + "</span>";
      btn.addEventListener("click", function () { insertTemplate(tpl.id); });
      panel.appendChild(btn);
    });
    document.body.appendChild(panel);
    var anchor = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
    if (anchor) {
      var rect = anchor.getBoundingClientRect();
      panel.style.top = (rect.bottom + 8) + "px";
      panel.style.left = Math.min(rect.left, window.innerWidth - 220) + "px";
    }
    setTimeout(function () {
      document.addEventListener("click", onTemplatesOutsideClick, true);
    }, 0);
  }

  function onTemplatesOutsideClick(e) {
    var panel = $(MODAL_ID + "-templates");
    if (!panel) {
      document.removeEventListener("click", onTemplatesOutsideClick, true);
      return;
    }
    if (panel.contains(e.target)) return;
    var btn = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
    if (btn && btn.contains(e.target)) return;
    closeTemplates();
  }

  function closeTemplates() {
    state.templatesOpen = false;
    var panel = $(MODAL_ID + "-templates");
    if (panel) panel.remove();
    document.removeEventListener("click", onTemplatesOutsideClick, true);
  }

  // ---- Tool selection ----------------------------------------------------

  const TOOLS = [
    { id: "pen", label: "Pen", icon: "ph-pencil-simple" },
    { id: "select", label: "Select", icon: "ph-cursor" },
    { id: "connector", label: "Connector", icon: "ph-arrows-left-right" },
    { id: "frame", label: "Frame / Section", icon: "ph-frame-corners" },
    { id: "note", label: "Comment", icon: "ph-chat-circle" },
  ];

  function selectTool(toolId) {
    if (TOOLS.some(function (t) { return t.id === toolId; })) {
      state.tool = toolId;
    }
    if (toolId !== "select") clearSelection();
    updateToolButtons();
    if (state.canvas) {
      state.canvas.style.cursor = toolId === "pen" ? "crosshair" : "default";
    }
    if (toolId === "note" && typeof window.showToast === "function") {
      window.showToast("Click anywhere to leave a comment.", "info");
    }
  }

  function updateToolButtons() {
    TOOLS.forEach(function (tool) {
      var btn = $(MODAL_ID + "-tool-" + tool.id) || $(MODAL_ID + "-tool-" + tool.id + "-std");
      if (btn) btn.classList.toggle("active", state.tool === tool.id);
    });
  }

  // ---- Inline text editing ----------------------------------------------

  function beginTextEdit(textId) {
    if (state.readOnly) return;
    var t = state.textElements.find(function (x) { return x.id === textId; });
    if (!t) return;
    state.editingText = { id: textId };
    var b = textBounds(t);
    var input = document.createElement("textarea");
    input.id = MODAL_ID + "-text-editor";
    input.className = "whiteboard-text-editor";
    input.value = t.text || "";
    var stage = state.canvas ? state.canvas.parentNode : null;
    if (stage) {
      // The editor is a plain DOM element in screen space, so map the world
      // bounds through the current view (zoom + pan) to overlay it exactly.
      var v = state.view || { zoom: 1, panX: 0, panY: 0 };
      input.style.left = (b.x * v.zoom + v.panX) + "px";
      input.style.top = (b.y * v.zoom + v.panY) + "px";
      input.style.minWidth = Math.max(80, b.w * v.zoom) + "px";
      input.style.minHeight = Math.max(24, b.h * v.zoom) + "px";
      input.style.fontSize = ((t.size || 16) * v.zoom) + "px";
      input.style.color = t.color || "#e6e6e6";
      stage.appendChild(input);
      input.focus();
    }
    var commit = function () {
      if (!state.editingText) return;
      var el = state.textElements.find(function (x) { return x.id === textId; });
      if (el) {
        el.text = String(input.value || "").slice(0, 5000);
        state.dirty = true;
        replayStrokes();
        void persistSnapshot();
        broadcastMutation("text", el.id);
      }
      if (input.parentNode) input.parentNode.removeChild(input);
      state.editingText = null;
    };
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        if (input.parentNode) input.parentNode.removeChild(input);
        state.editingText = null;
      } else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) {
        commit();
      }
      ev.stopPropagation();
    });
  }

  function deleteSelection() {
    if (state.readOnly || !state.selection) return;
    var sel = state.selection;
    var id = sel.id;
    if (sel.kind === "shape") {
      state.shapes = state.shapes.filter(function (s) { return s.id !== id; });
      state.connectors = state.connectors.filter(function (c) {
        return !(c.from && c.from.shapeId === id) && !(c.to && c.to.shapeId === id);
      });
    } else if (sel.kind === "text") {
      state.textElements = state.textElements.filter(function (t) { return t.id !== id; });
    } else if (sel.kind === "connector") {
      state.connectors = state.connectors.filter(function (c) { return c.id !== id; });
    } else if (sel.kind === "frame") {
      state.frames = state.frames.filter(function (f) { return f.id !== id; });
    }
    clearSelection();
    state.dirty = true;
    replayStrokes();
    void persistSnapshot();
    broadcastOp("delete", { id: id, actor_id: currentUserId() });
  }

  // ---- Multi-select / marquee -------------------------------------------

  // All selectable objects with a bounding box, in render order.
  function allSelectables() {
    var out = [];
    (state.frames || []).forEach(function (f) {
      out.push({ kind: "frame", id: f.id, bounds: { x: f.x, y: f.y, w: f.w, h: f.h } });
    });
    (state.shapes || []).forEach(function (s) {
      out.push({ kind: "shape", id: s.id, bounds: shapeBounds(s) });
    });
    (state.images || []).forEach(function (im) {
      out.push({ kind: "image", id: im.id, bounds: { x: im.x, y: im.y, w: im.w, h: im.h } });
    });
    (state.textElements || []).forEach(function (t) {
      out.push({ kind: "text", id: t.id, bounds: textBounds(t) });
    });
    (state.connectors || []).forEach(function (c) {
      var a = connectorEndpoint(c.from);
      var b = connectorEndpoint(c.to);
      if (a && b) {
        out.push({
          kind: "connector",
          id: c.id,
          bounds: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) },
        });
      }
    });
    return out;
  }

  function objectByKind(kind, id) {
    if (kind === "shape") return state.shapes.find(function (s) { return s.id === id; }) || null;
    if (kind === "text") return state.textElements.find(function (t) { return t.id === id; }) || null;
    if (kind === "connector") return state.connectors.find(function (c) { return c.id === id; }) || null;
    if (kind === "frame") return state.frames.find(function (f) { return f.id === id; }) || null;
    if (kind === "image") return state.images.find(function (im) { return im.id === id; }) || null;
    return null;
  }

  function inMultiSelection(kind, id) {
    return state.multiSelection.some(function (s) { return s.kind === kind && s.id === id; });
  }

  function toggleMultiSelect(hit) {
    if (inMultiSelection(hit.kind, hit.id)) {
      state.multiSelection = state.multiSelection.filter(function (s) { return !(s.kind === hit.kind && s.id === hit.id); });
      if (state.selection && state.selection.kind === hit.kind && state.selection.id === hit.id) {
        state.selection = null;
      }
    } else {
      state.multiSelection.push({ kind: hit.kind, id: hit.id });
      state.selection = { kind: hit.kind, id: hit.id };
    }
    renderSelection();
  }

  function selectionObjects() {
    // When a single object is selected (no multi-select), operate on it alone.
    if (state.multiSelection.length === 0) {
      if (!state.selection) return [];
      var single = objectByKind(state.selection.kind, state.selection.id);
      return single ? [{ kind: state.selection.kind, id: state.selection.id, obj: single }] : [];
    }
    return state.multiSelection
      .map(function (s) { return { kind: s.kind, id: s.id, obj: objectByKind(s.kind, s.id) }; })
      .filter(function (s) { return !!s.obj; });
  }

  function drawMarquee() {
    if (!state.overlayCtx || !state.marquee) return;
    var octx = state.overlayCtx;
    octx.clearRect(0, 0, state.overlay.width, state.overlay.height);
    applyView(octx);
    var a = state.marquee.start;
    var b = state.marquee.current;
    octx.strokeStyle = "#36c5ff";
    octx.lineWidth = 1 / (state.view.zoom || 1);
    octx.setLineDash([5 / (state.view.zoom || 1), 4 / (state.view.zoom || 1)]);
    octx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    octx.setLineDash([]);
    octx.fillStyle = "rgba(54,197,255,0.08)";
    octx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  }

  function finishMarquee() {
    if (!state.marquee) return;
    var a = state.marquee.start;
    var b = state.marquee.current;
    state.marquee = null;
    var minX = Math.min(a.x, b.x);
    var minY = Math.min(a.y, b.y);
    var maxX = Math.max(a.x, b.x);
    var maxY = Math.max(a.y, b.y);
    var hits = allSelectables().filter(function (s) {
      var sb = s.bounds;
      return sb.x <= maxX && sb.x + sb.w >= minX && sb.y <= maxY && sb.y + sb.h >= minY;
    });
    state.multiSelection = hits.map(function (s) { return { kind: s.kind, id: s.id }; });
    if (state.multiSelection.length === 1) {
      state.selection = state.multiSelection[0];
    } else if (state.multiSelection.length > 1) {
      state.selection = null;
    }
    renderSelection();
  }

  // ---- Grouping ---------------------------------------------------------

  // Resolve the full set of ids that move together with a given id (its group
  // membership, recursively).
  function groupMembersOf(id) {
    var out = [id];
    var changed = true;
    while (changed) {
      changed = false;
      state.groups.forEach(function (g) {
        var intersects = out.some(function (oid) { return g.childIds.indexOf(oid) !== -1; });
        if (intersects) {
          g.childIds.forEach(function (cid) {
            if (out.indexOf(cid) === -1) { out.push(cid); changed = true; }
          });
        }
      });
    }
    return out;
  }

  function groupSelection() {
    var sel = selectionObjects();
    if (sel.length < 2) {
      if (typeof window.showToast === "function") {
        window.showToast("Select at least two objects to group.", "info");
      }
      return;
    }
    var ids = sel.map(function (s) { return s.id; });
    state.groups.push({ id: nextTemplateId("grp"), childIds: ids });
    state.multiSelection = [];
    state.selection = { kind: "group", id: state.groups[state.groups.length - 1].id };
    state.dirty = true;
    renderSelection();
    void persistSnapshot();
    broadcastOp("groups", { groups: state.groups, actor_id: currentUserId() });
  }

  function ungroupSelection() {
    var sel = selectionObjects();
    var ids = sel.map(function (s) { return s.id; });
    state.groups = state.groups.filter(function (g) {
      return !g.childIds.some(function (cid) { return ids.indexOf(cid) !== -1; });
    });
    state.selection = null;
    state.multiSelection = [];
    state.dirty = true;
    renderSelection();
    void persistSnapshot();
    broadcastOp("groups", { groups: state.groups, actor_id: currentUserId() });
  }

  // ---- Alignment / distribution / z-order / duplicate --------------------

  function alignSelection(mode) {
    var sel = selectionObjects();
    if (sel.length < 2) return;
    alignObjects(sel.map(function (s) { return s.obj; }), mode);
    afterArrange(sel);
  }

  function distributeSelection(mode) {
    var sel = selectionObjects();
    if (sel.length < 3) {
      if (typeof window.showToast === "function") {
        window.showToast("Select at least three objects to distribute.", "info");
      }
      return;
    }
    distributeObjects(sel.map(function (s) { return s.obj; }), mode);
    afterArrange(sel);
  }

  function afterArrange(sel) {
    state.dirty = true;
    replayStrokes();
    renderSelection();
    void persistSnapshot();
    sel.forEach(function (s) { broadcastMutation(s.kind, s.id); });
  }

  function bringToFront() {
    var sel = selectionObjects();
    var ids = sel.map(function (s) { return s.id; });
    state.shapes = reorderItems(state.shapes, ids, "front");
    state.textElements = reorderItems(state.textElements, ids, "front");
    state.images = reorderItems(state.images, ids, "front");
    state.connectors = reorderItems(state.connectors, ids, "front");
    afterArrange(sel);
  }

  function sendToBack() {
    var sel = selectionObjects();
    var ids = sel.map(function (s) { return s.id; });
    state.shapes = reorderItems(state.shapes, ids, "back");
    state.textElements = reorderItems(state.textElements, ids, "back");
    state.images = reorderItems(state.images, ids, "back");
    state.connectors = reorderItems(state.connectors, ids, "back");
    afterArrange(sel);
  }

  function duplicateSelection() {
    var sel = selectionObjects();
    if (sel.length === 0) return;
    var offset = 24;
    sel.forEach(function (s) {
      var copy = JSON.parse(JSON.stringify(s.obj));
      copy.id = nextTemplateId(prefixForKind(s.kind));
      copy.x = Number(copy.x || 0) + offset;
      copy.y = Number(copy.y || 0) + offset;
      if (s.kind === "shape") state.shapes.push(copy);
      else if (s.kind === "text") state.textElements.push(copy);
      else if (s.kind === "image") state.images.push(copy);
      else if (s.kind === "connector") state.connectors.push(copy);
      else if (s.kind === "frame") {
        copy.childIds = [];
        state.frames.push(copy);
      }
      if (s.kind === "shape") {
        // Duplicate attached connectors with the copy.
        state.connectors.forEach(function (c) {
          if (c.from && c.from.shapeId === s.id) {
            var cc = JSON.parse(JSON.stringify(c));
            cc.id = nextTemplateId("cn");
            cc.from = Object.assign({}, cc.from, { shapeId: copy.id });
            state.connectors.push(cc);
          }
        });
      }
    });
    state.multiSelection = [];
    state.selection = null;
    state.dirty = true;
    replayStrokes();
    renderSelection();
    void persistSnapshot();
    broadcastOp("template", {
      shapes: state.shapes,
      text_elements: state.textElements,
      actor_id: currentUserId(),
    });
  }

  function prefixForKind(kind) {
    if (kind === "shape") return "sh";
    if (kind === "text") return "tx";
    if (kind === "image") return "im";
    if (kind === "connector") return "cn";
    if (kind === "frame") return "fr";
    return "el";
  }

  // ---- Image embedding --------------------------------------------------

  const MAX_IMAGE_DATA_URL = 650000;

  function insertImageFromFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      if (typeof window.showToast === "function") {
        window.showToast("Please choose an image file.", "error");
      }
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      if (typeof window.showToast === "function") {
        window.showToast("Image too large (max 3MB).", "error");
      }
      return;
    }
    var reader = new FileReader();
    reader.onload = function (e) {
      var src = String(e.target.result || "");
      // Downscale to a bounded canvas so the payload stays within the artifact
      // size cap (image embedding is not free: the full data URL is persisted).
      var img = new Image();
      img.onload = function () {
        var MAX_DIM = 1024;
        var scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        var ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, c.width, c.height);
        var out = c.toDataURL("image/png");
        if (out.length > MAX_IMAGE_DATA_URL) {
          if (typeof window.showToast === "function") {
            window.showToast("Image too large to embed (max ~0.6MB data).", "error");
          }
          return;
        }
        insertImageAtCenter(out, c.width, c.height);
      };
      img.onerror = function () {
        if (typeof window.showToast === "function") {
          window.showToast("Could not read that image.", "error");
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  }

  function insertImageAtCenter(src, w, h) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") {
        window.showToast("This whiteboard is read-only.", "info");
      }
      return;
    }
    var canvas = state.canvas;
    var width = canvas ? (canvas.width / (window.devicePixelRatio || 1)) : 800;
    var height = canvas ? (canvas.height / (window.devicePixelRatio || 1)) : 600;
    var dispW = Math.min(320, Math.max(48, w || 100));
    var dispH = Math.min(240, Math.max(48, h || 80));
    var im = {
      id: nextTemplateId("im"),
      x: Math.max(0, width / 2 - dispW / 2),
      y: Math.max(0, height / 2 - dispH / 2),
      w: dispW,
      h: dispH,
      src: src,
    };
    state.images.push(im);
    state.selection = { kind: "image", id: im.id };
    state.multiSelection = [];
    state.dirty = true;
    replayStrokes();
    renderSelection();
    void persistSnapshot();
    broadcastOp("image", { image: im, actor_id: currentUserId() });
  }

  function applyRemoteImage(op) {
    if (!op.image || !op.image.id) return;
    var existing = state.images.find(function (x) { return x.id === op.image.id; });
    if (existing) Object.assign(existing, op.image);
    else state.images.push(op.image);
    replayStrokes();
  }

  // ---- Minimap ----------------------------------------------------------

  function contentBounds() {
    var boxes = [];
    (state.strokes || []).forEach(function (s) {
      (s.points || []).forEach(function (p) { boxes.push({ x: p.x, y: p.y, w: 0, h: 0 }); });
    });
    allSelectables().forEach(function (s) { boxes.push(s.bounds); });
    return unionBounds(boxes);
  }

  function renderMinimap() {
    if (!state.minimapVisible) return;
    var mini = $(MODAL_ID + "-minimap");
    if (!mini || !state.canvas) return;
    var mctx = mini.getContext("2d");
    var MW = mini.width;
    var MH = mini.height;
    var pad = 8;
    mctx.clearRect(0, 0, MW, MH);
    mctx.fillStyle = "rgba(12,12,18,0.72)";
    mctx.fillRect(0, 0, MW, MH);
    mctx.strokeStyle = "rgba(255,255,255,0.18)";
    mctx.strokeRect(0.5, 0.5, MW - 1, MH - 1);
    var cb = contentBounds();
    if (!cb) return;
    var scale = Math.min((MW - pad * 2) / Math.max(1, cb.w), (MH - pad * 2) / Math.max(1, cb.h));
    scale = Math.min(scale, 0.5);
    var ox = pad + ((MW - pad * 2) - cb.w * scale) / 2 - cb.x * scale;
    var oy = pad + ((MH - pad * 2) - cb.h * scale) / 2 - cb.y * scale;
    mctx.fillStyle = "rgba(54,197,255,0.35)";
    (state.shapes || []).forEach(function (s) {
      var b = shapeBounds(s);
      mctx.fillRect(ox + b.x * scale, oy + b.y * scale, Math.max(1, b.w * scale), Math.max(1, b.h * scale));
    });
    (state.images || []).forEach(function (im) {
      mctx.fillRect(ox + im.x * scale, oy + im.y * scale, Math.max(1, im.w * scale), Math.max(1, im.h * scale));
    });
    (state.textElements || []).forEach(function (t) {
      var b = textBounds(t);
      mctx.fillRect(ox + b.x * scale, oy + b.y * scale, Math.max(1, b.w * scale), Math.max(1, b.h * scale));
    });
    mctx.strokeStyle = "rgba(230,230,230,0.5)";
    (state.strokes || []).forEach(function (s) {
      var pts = s.points || [];
      if (!pts.length) return;
      mctx.beginPath();
      mctx.moveTo(ox + pts[0].x * scale, oy + pts[0].y * scale);
      for (var i = 1; i < pts.length; i++) mctx.lineTo(ox + pts[i].x * scale, oy + pts[i].y * scale);
      mctx.stroke();
    });
    // Viewport rectangle.
    var v = state.view || { zoom: 1, panX: 0, panY: 0 };
    var vx = -v.panX / v.zoom;
    var vy = -v.panY / v.zoom;
    var vw = (state.canvas.width / (window.devicePixelRatio || 1)) / v.zoom;
    var vh = (state.canvas.height / (window.devicePixelRatio || 1)) / v.zoom;
    mctx.strokeStyle = "#ffd166";
    mctx.lineWidth = 1.5;
    mctx.strokeRect(ox + vx * scale, oy + vy * scale, Math.max(2, vw * scale), Math.max(2, vh * scale));
  }

  function scheduleMinimap() {
    if (state.minimapTimer) return;
    state.minimapTimer = setTimeout(function () {
      state.minimapTimer = null;
      renderMinimap();
    }, 120);
  }

  function minimapPointer(e) {
    var mini = $(MODAL_ID + "-minimap");
    if (!mini || !state.canvas) return;
    var rect = mini.getBoundingClientRect();
    var cb = contentBounds();
    if (!cb) return;
    var MW = mini.width;
    var MH = mini.height;
    var pad = 8;
    var scale = Math.min((MW - pad * 2) / Math.max(1, cb.w), (MH - pad * 2) / Math.max(1, cb.h));
    scale = Math.min(scale, 0.5);
    var ox = pad + ((MW - pad * 2) - cb.w * scale) / 2 - cb.x * scale;
    var oy = pad + ((MH - pad * 2) - cb.h * scale) / 2 - cb.y * scale;
    var wx = (e.clientX - rect.left - ox) / scale;
    var wy = (e.clientY - rect.top - oy) / scale;
    var v = state.view;
    var vw = (state.canvas.width / (window.devicePixelRatio || 1)) / v.zoom;
    var vh = (state.canvas.height / (window.devicePixelRatio || 1)) / v.zoom;
    v.panX = -(wx - vw / 2) * v.zoom;
    v.panY = -(wy - vh / 2) * v.zoom;
    redraw();
    renderMinimap();
  }

  function toggleMinimap() {
    state.minimapVisible = !state.minimapVisible;
    var mini = $(MODAL_ID + "-minimap");
    if (mini) mini.classList.toggle("hidden", !state.minimapVisible);
    var btn = $(MODAL_ID + "-minimap-btn");
    if (btn) btn.classList.toggle("active", state.minimapVisible);
    if (state.minimapVisible) renderMinimap();
  }

  // ---- Board comments (notes) -------------------------------------------

  function addNoteAt(x, y) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") {
        window.showToast("This whiteboard is read-only.", "info");
      }
      return;
    }
    var note = {
      id: nextTemplateId("nt"),
      x: Math.round(x),
      y: Math.round(y),
      text: "",
      author: currentUserName(),
      ts: Date.now(),
      color: "#ffd166",
      resolved: false,
    };
    state.notes.push(note);
    state.dirty = true;
    replayStrokes();
    void persistSnapshot();
    broadcastOp("note", { note: note, actor_id: currentUserId() });
    openNotePopup(note.id);
  }

  function openNotePopup(noteId) {
    closeNotePopup();
    var note = state.notes.find(function (n) { return n.id === noteId; });
    if (!note) return;
    var popup = document.createElement("div");
    popup.id = MODAL_ID + "-note-popup";
    popup.className = "whiteboard-note-popup";
    var textarea = document.createElement("textarea");
    textarea.placeholder = "Comment on the board...";
    textarea.value = note.text;
    var head = document.createElement("div");
    head.className = "whiteboard-note-head";
    var author = document.createElement("span");
    author.textContent = note.author || "Comment";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.innerHTML = '<i class="ph ph-x"></i>';
    closeBtn.addEventListener("click", closeNotePopup);
    head.appendChild(author);
    head.appendChild(closeBtn);
    var actions = document.createElement("div");
    actions.className = "whiteboard-note-actions";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-sm";
    saveBtn.textContent = "Save";
    saveBtn.addEventListener("click", function () {
      note.text = String(textarea.value || "").slice(0, 5000);
      note.ts = Date.now();
      state.dirty = true;
      replayStrokes();
      void persistSnapshot();
      broadcastOp("note", { note: note, actor_id: currentUserId() });
      closeNotePopup();
    });
    var resolveBtn = document.createElement("button");
    resolveBtn.type = "button";
    resolveBtn.className = "btn btn-secondary btn-sm";
    resolveBtn.textContent = note.resolved ? "Reopen" : "Resolve";
    resolveBtn.addEventListener("click", function () {
      note.resolved = !note.resolved;
      state.dirty = true;
      replayStrokes();
      void persistSnapshot();
      broadcastOp("note", { note: note, actor_id: currentUserId() });
      closeNotePopup();
    });
    var delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger btn-sm";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", function () {
      state.notes = state.notes.filter(function (n) { return n.id !== noteId; });
      state.dirty = true;
      replayStrokes();
      void persistSnapshot();
      broadcastOp("delete", { id: noteId, actor_id: currentUserId() });
      closeNotePopup();
    });
    actions.appendChild(saveBtn);
    actions.appendChild(resolveBtn);
    actions.appendChild(delBtn);
    popup.appendChild(head);
    popup.appendChild(textarea);
    popup.appendChild(actions);
    document.body.appendChild(popup);
    var stage = state.canvas ? state.canvas.parentNode : null;
    if (stage) {
      var v = state.view || { zoom: 1, panX: 0, panY: 0 };
      popup.style.left = Math.min(window.innerWidth - 280, Math.max(8, (note.x * v.zoom + v.panX) + 14)) + "px";
      popup.style.top = Math.max(8, (note.y * v.zoom + v.panY) - 20) + "px";
    }
    textarea.focus();
    setTimeout(function () {
      document.addEventListener("mousedown", onNotePopupOutside, true);
    }, 0);
  }

  function onNotePopupOutside(e) {
    var popup = $(MODAL_ID + "-note-popup");
    if (!popup) {
      document.removeEventListener("mousedown", onNotePopupOutside, true);
      return;
    }
    if (popup.contains(e.target)) return;
    closeNotePopup();
  }

  function closeNotePopup() {
    var popup = $(MODAL_ID + "-note-popup");
    if (popup) popup.remove();
    document.removeEventListener("mousedown", onNotePopupOutside, true);
  }

  function applyRemoteNote(op) {
    if (!op.note || !op.note.id) return;
    var existing = state.notes.find(function (n) { return n.id === op.note.id; });
    if (existing) Object.assign(existing, op.note);
    else state.notes.push(op.note);
    replayStrokes();
  }

  // ---- Modal lifecycle ---------------------------------------------------

   function ensureModal(opts) {
     if ($(MODAL_ID)) return;
     if (typeof window.ArtifactPanel === "undefined") {
       buildFallbackModal();
       wireControls();
       return;
     }
     const canvasHtml =
       '<div class="whiteboard-toolbar">' +
         '<div class="whiteboard-field">' +
           '<label for="' + MODAL_ID + '-color"><i class="ph ph-palette"></i></label>' +
           '<input type="color" id="' + MODAL_ID + '-color" value="#e6e6e6">' +
         '</div>' +
         '<div class="whiteboard-field">' +
           '<label for="' + MODAL_ID + '-width"><i class="ph ph-circle"></i></label>' +
           '<input type="range" id="' + MODAL_ID + '-width" min="1" max="20" value="3">' +
         '</div>' +
         '<button id="' + MODAL_ID + '-tool-pen" class="whiteboard-tool-btn active" title="Pen"><i class="ph ph-pencil-simple"></i></button>' +
         '<button id="' + MODAL_ID + '-tool-select" class="whiteboard-tool-btn" title="Select / move / resize"><i class="ph ph-cursor"></i></button>' +
         '<button id="' + MODAL_ID + '-tool-connector" class="whiteboard-tool-btn" title="Connector"><i class="ph ph-arrows-left-right"></i></button>' +
         '<button id="' + MODAL_ID + '-tool-frame" class="whiteboard-tool-btn" title="Frame / section"><i class="ph ph-frame-corners"></i></button>' +
         '<button id="' + MODAL_ID + '-undo" class="whiteboard-tool-btn" title="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
         '<button id="' + MODAL_ID + '-redo" class="whiteboard-tool-btn" title="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
         '<button id="' + MODAL_ID + '-clear" class="whiteboard-tool-btn" title="Clear"><i class="ph ph-trash"></i></button>' +
          '<button id="' + MODAL_ID + '-save" class="whiteboard-tool-btn" title="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
          '<button id="' + MODAL_ID + '-export-png" class="whiteboard-tool-btn" title="Export PNG"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-export-jpeg" class="whiteboard-tool-btn" title="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-export-svg" class="whiteboard-tool-btn" title="Export SVG"><i class="ph ph-bezier-curve"></i></button>' +
          '<button id="' + MODAL_ID + '-print" class="whiteboard-tool-btn" title="Print"><i class="ph ph-printer"></i></button>' +
          '<input type="file" id="' + MODAL_ID + '-import-file" accept=".plexiboard" style="display:none">' +
          '<button id="' + MODAL_ID + '-import" class="whiteboard-tool-btn" title="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
          '<button id="' + MODAL_ID + '-templates-btn" class="whiteboard-tool-btn" title="Templates"><i class="ph ph-shapes"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-out" class="whiteboard-tool-btn" title="Zoom out"><i class="ph ph-minus"></i></button>' +
          '<span class="whiteboard-zoom-level" id="' + MODAL_ID + '-zoom-level">100%</span>' +
          '<button id="' + MODAL_ID + '-zoom-in" class="whiteboard-tool-btn" title="Zoom in"><i class="ph ph-plus"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-reset" class="whiteboard-tool-btn" title="Reset view"><i class="ph ph-crosshair"></i></button>' +
          '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
          '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
         '<span class="whiteboard-readonly-badge hidden" id="' + MODAL_ID + '-readonly"><i class="ph ph-lock"></i> Read-only</span>' +
       '</div>' +
       '<div class="whiteboard-toolbar whiteboard-toolbar-arrange">' +
         '<button id="' + MODAL_ID + '-group" class="whiteboard-tool-btn" title="Group selection"><i class="ph ph-copy-simple"></i></button>' +
         '<button id="' + MODAL_ID + '-ungroup" class="whiteboard-tool-btn" title="Ungroup"><i class="ph ph-scissors"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<button id="' + MODAL_ID + '-align-left" class="whiteboard-tool-btn" title="Align left"><i class="ph ph-text-align-left"></i></button>' +
         '<button id="' + MODAL_ID + '-align-center" class="whiteboard-tool-btn" title="Align center"><i class="ph ph-text-align-center"></i></button>' +
         '<button id="' + MODAL_ID + '-align-right" class="whiteboard-tool-btn" title="Align right"><i class="ph ph-text-align-right"></i></button>' +
         '<button id="' + MODAL_ID + '-align-top" class="whiteboard-tool-btn" title="Align top"><i class="ph ph-text-align-justify"></i></button>' +
         '<button id="' + MODAL_ID + '-align-middle" class="whiteboard-tool-btn" title="Align middle"><i class="ph ph-rows"></i></button>' +
         '<button id="' + MODAL_ID + '-align-bottom" class="whiteboard-tool-btn" title="Align bottom"><i class="ph ph-text-align-bottom"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<button id="' + MODAL_ID + '-distribute-h" class="whiteboard-tool-btn" title="Distribute horizontally"><i class="ph ph-columns"></i></button>' +
         '<button id="' + MODAL_ID + '-distribute-v" class="whiteboard-tool-btn" title="Distribute vertically"><i class="ph ph-rows"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<button id="' + MODAL_ID + '-duplicate" class="whiteboard-tool-btn" title="Duplicate (Ctrl+D)"><i class="ph ph-copy"></i></button>' +
         '<button id="' + MODAL_ID + '-front" class="whiteboard-tool-btn" title="Bring to front"><i class="ph ph-arrow-elbow-down-right"></i></button>' +
         '<button id="' + MODAL_ID + '-back" class="whiteboard-tool-btn" title="Send to back"><i class="ph ph-arrow-elbow-up-left"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<input type="file" id="' + MODAL_ID + '-image-file" accept="image/*" style="display:none">' +
         '<button id="' + MODAL_ID + '-image" class="whiteboard-tool-btn" title="Embed image"><i class="ph ph-image"></i></button>' +
         '<button id="' + MODAL_ID + '-minimap-btn" class="whiteboard-tool-btn active" title="Toggle minimap"><i class="ph ph-map-trifold"></i></button>' +
         '<span class="whiteboard-hint">Shift+click / drag: multi-select</span>' +
       '</div>' +
       '<div class="whiteboard-stage">' +
         '<canvas id="' + MODAL_ID + '-canvas" class="whiteboard-canvas"></canvas>' +
         '<canvas id="' + MODAL_ID + '-overlay" class="whiteboard-overlay"></canvas>' +
         '<canvas id="' + MODAL_ID + '-minimap" class="whiteboard-minimap"></canvas>' +
       '</div>';
     window.ArtifactPanel.createPanel({
       modalId: MODAL_ID,
       title: state.artifact && state.artifact.title ? state.artifact.title : "Whiteboard",
       icon: PHOSPHOR_ICON,
       contentHtml: canvasHtml,
       attachTo: opts && opts.attachTo,
       onOpen: function () {
         // Canvas setup + snapshot load is handled in openWhiteboard
       },
       onClose: closeWhiteboard,
     });
     wireControls();
   }

   function buildFallbackModal() {
     var modal = document.createElement("div");
     modal.id = MODAL_ID;
     modal.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:9999;display:flex;flex-direction:column;background:#16161f;border:1px solid #2a2a36;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.5);width:min(92vw,1100px);height:min(88vh,760px);overflow:hidden;";
     modal.innerHTML =
       '<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid #2a2a36;cursor:grab;user-select:none;" id="' + MODAL_ID + '-header">' +
         '<span style="font-weight:600;color:#e6e6f0;">' + escapeHtmlText(state.artifact && state.artifact.title ? state.artifact.title : "Whiteboard") + '</span>' +
         '<button id="' + MODAL_ID + '-close" style="background:none;border:none;color:#b6b6c2;cursor:pointer;font-size:18px;padding:0 4px;">&times;</button>' +
       '</div>' +
       '<div style="flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden;" id="' + MODAL_ID + '-body">' +
         '<div class="whiteboard-toolbar" style="padding:8px 12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #2a2a36;flex-shrink:0;">' +
           '<div class="whiteboard-field"><label for="' + MODAL_ID + '-color"><i class="ph ph-palette"></i></label><input type="color" id="' + MODAL_ID + '-color" value="#e6e6e6"></div>' +
           '<div class="whiteboard-field"><label for="' + MODAL_ID + '-width"><i class="ph ph-circle"></i></label><input type="range" id="' + MODAL_ID + '-width" min="1" max="20" value="3"></div>' +
           '<button id="' + MODAL_ID + '-undo" class="whiteboard-tool-btn" title="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
           '<button id="' + MODAL_ID + '-redo" class="whiteboard-tool-btn" title="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
           '<button id="' + MODAL_ID + '-clear" class="whiteboard-tool-btn" title="Clear"><i class="ph ph-trash"></i></button>' +
            '<button id="' + MODAL_ID + '-save" class="whiteboard-tool-btn" title="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
            '<button id="' + MODAL_ID + '-export-png" class="whiteboard-tool-btn" title="Export PNG"><i class="ph ph-image"></i></button>' +
            '<button id="' + MODAL_ID + '-export-jpeg" class="whiteboard-tool-btn" title="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-export-svg" class="whiteboard-tool-btn" title="Export SVG"><i class="ph ph-bezier-curve"></i></button>' +
            '<button id="' + MODAL_ID + '-print" class="whiteboard-tool-btn" title="Print"><i class="ph ph-printer"></i></button>' +
            '<input type="file" id="' + MODAL_ID + '-import-file" accept=".plexiboard" style="display:none">' +
            '<button id="' + MODAL_ID + '-import" class="whiteboard-tool-btn" title="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
            '<button id="' + MODAL_ID + '-templates-btn" class="whiteboard-tool-btn" title="Templates"><i class="ph ph-shapes"></i></button>' +
            '<button id="' + MODAL_ID + '-zoom-out" class="whiteboard-tool-btn" title="Zoom out"><i class="ph ph-minus"></i></button>' +
            '<span class="whiteboard-zoom-level" id="' + MODAL_ID + '-zoom-level">100%</span>' +
            '<button id="' + MODAL_ID + '-zoom-in" class="whiteboard-tool-btn" title="Zoom in"><i class="ph ph-plus"></i></button>' +
            '<button id="' + MODAL_ID + '-zoom-reset" class="whiteboard-tool-btn" title="Reset view"><i class="ph ph-crosshair"></i></button>' +
            '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
            '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
           '<span class="whiteboard-readonly-badge hidden" id="' + MODAL_ID + '-readonly"><i class="ph ph-lock"></i> Read-only</span>' +
         '</div>' +
         '<div class="whiteboard-stage" style="flex:1;position:relative;min-height:0;">' +
           '<canvas id="' + MODAL_ID + '-canvas" class="whiteboard-canvas" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair;"></canvas>' +
           '<canvas id="' + MODAL_ID + '-overlay" class="whiteboard-overlay" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>' +
         '</div>' +
       '</div>';
      document.body.appendChild(modal);
      var header = $(MODAL_ID + '-header');
      if (header) {
       header.addEventListener("mousedown", function (e) {
         if (e.button !== 0) return;
         var startX = e.clientX;
         var startY = e.clientY;
         var origLeft = modal.offsetLeft;
         var origTop = modal.offsetTop;
         function onMove(me) {
           var dx = me.clientX - startX;
           var dy = me.clientY - startY;
           modal.style.left = (origLeft + dx) + "px";
           modal.style.top = (origTop + dy) + "px";
           modal.style.transform = "none";
         }
         function onUp() {
           document.removeEventListener("mousemove", onMove);
           document.removeEventListener("mouseup", onUp);
         }
         document.addEventListener("mousemove", onMove);
         document.addEventListener("mouseup", onUp);
       });
     }
     var closeBtn = $(MODAL_ID + '-close');
     if (closeBtn) {
       closeBtn.addEventListener("click", closeWhiteboard);
     }
   }

  function wireControls() {
    const saveBtn = $(MODAL_ID + "-save");
    if (saveBtn) saveBtn.addEventListener("click", function () { void persistSnapshot(); });

    // Tool buttons (pen / select / connector / frame).
    TOOLS.forEach(function (tool) {
      var btn = $(MODAL_ID + "-tool-" + tool.id);
      if (btn) btn.addEventListener("click", function () { selectTool(tool.id); });
    });

    const templatesBtn = $(MODAL_ID + "-templates-btn");
    if (templatesBtn) templatesBtn.addEventListener("click", toggleTemplates);

    const clearBtn = $(MODAL_ID + "-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (state.readOnly) {
          if (typeof window.showToast === "function") {
            window.showToast("This whiteboard is read-only.", "info");
          }
          return;
        }
         if (state.ctx) {
           state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
         }
         state.strokes = [];
         state.undoStack = [];
         state.redoStack = [];
         state.shapes = [];
         state.textElements = [];
         state.connectors = [];
         state.frames = [];
         state.images = [];
         state.groups = [];
         state.notes = [];
         clearSelection();
         state.dirty = true;
         updateUndoButtons();
         void persistSnapshot();
      });
    }

    const undoBtn = $(MODAL_ID + "-undo");
    if (undoBtn) undoBtn.addEventListener("click", undo);

     const redoBtn = $(MODAL_ID + "-redo");
     if (redoBtn) redoBtn.addEventListener("click", redo);

     const exportPngBtn = $(MODAL_ID + "-export-png");
     if (exportPngBtn) exportPngBtn.addEventListener("click", exportWhiteboardPNG);

     const exportJpegBtn = $(MODAL_ID + "-export-jpeg");
     if (exportJpegBtn) exportJpegBtn.addEventListener("click", exportWhiteboardJPEG);

     const exportSvgBtn = $(MODAL_ID + "-export-svg");
     if (exportSvgBtn) exportSvgBtn.addEventListener("click", exportWhiteboardSVG);

     const printBtn = $(MODAL_ID + "-print");
     if (printBtn) printBtn.addEventListener("click", exportWhiteboardPDF);

     const importBtn = $(MODAL_ID + "-import");
     const importFile = $(MODAL_ID + "-import-file");
     if (importBtn && importFile) {
       importBtn.addEventListener("click", function () { importFile.click(); });
       importFile.addEventListener("change", function () {
         if (importFile.files && importFile.files[0]) {
           loadPlexiboardFile(importFile.files[0]);
           importFile.value = "";
         }
       });
     }

     const colorInput = $(MODAL_ID + "-color");
    if (colorInput) {
      colorInput.addEventListener("input", function () {
        state.color = colorInput.value;
        sendCursor(state.lastPointerPos);
      });
    }

    const widthInput = $(MODAL_ID + "-width");
    if (widthInput) {
      widthInput.addEventListener("input", function () {
        state.lineWidth = Number(widthInput.value) || 3;
      });
    }

    const canvas = $(MODAL_ID + "-canvas");
    if (canvas) {
      canvas.addEventListener("pointerdown", beginStroke);
      canvas.addEventListener("pointermove", extendStroke);
      window.addEventListener("pointerup", endStroke);
      canvas.addEventListener("pointerleave", endStroke);
      canvas.addEventListener("wheel", onWheel, { passive: false });
      canvas.addEventListener("dblclick", onCanvasDblClick);
    }

    const zoomInBtn = $(MODAL_ID + "-zoom-in");
    const zoomOutBtn = $(MODAL_ID + "-zoom-out");
    const zoomResetBtn = $(MODAL_ID + "-zoom-reset");
    if (zoomInBtn) zoomInBtn.addEventListener("click", function () {
      const rect = state.canvas ? state.canvas.getBoundingClientRect() : { width: 0, height: 0 };
      zoomAt(1.2, rect.width / 2, rect.height / 2);
    });
    if (zoomOutBtn) zoomOutBtn.addEventListener("click", function () {
      const rect = state.canvas ? state.canvas.getBoundingClientRect() : { width: 0, height: 0 };
      zoomAt(1 / 1.2, rect.width / 2, rect.height / 2);
    });
    if (zoomResetBtn) zoomResetBtn.addEventListener("click", resetView);

    // Arrange / transform tools.
    const groupBtn = $(MODAL_ID + "-group");
    if (groupBtn) groupBtn.addEventListener("click", groupSelection);
    const ungroupBtn = $(MODAL_ID + "-ungroup");
    if (ungroupBtn) ungroupBtn.addEventListener("click", ungroupSelection);
    [
      ["-align-left", "left"],
      ["-align-center", "center"],
      ["-align-right", "right"],
      ["-align-top", "top"],
      ["-align-middle", "middle"],
      ["-align-bottom", "bottom"],
    ].forEach(function (pair) {
      var btn = $(MODAL_ID + pair[0]);
      if (btn) btn.addEventListener("click", function () { alignSelection(pair[1]); });
    });
    const distH = $(MODAL_ID + "-distribute-h");
    if (distH) distH.addEventListener("click", function () { distributeSelection("horizontal"); });
    const distV = $(MODAL_ID + "-distribute-v");
    if (distV) distV.addEventListener("click", function () { distributeSelection("vertical"); });
    const dupBtn = $(MODAL_ID + "-duplicate");
    if (dupBtn) dupBtn.addEventListener("click", duplicateSelection);
    const frontBtn = $(MODAL_ID + "-front");
    if (frontBtn) frontBtn.addEventListener("click", bringToFront);
    const backBtn = $(MODAL_ID + "-back");
    if (backBtn) backBtn.addEventListener("click", sendToBack);
    const minimapBtn = $(MODAL_ID + "-minimap-btn");
    if (minimapBtn) minimapBtn.addEventListener("click", toggleMinimap);

    const imageBtn = $(MODAL_ID + "-image");
    const imageFile = $(MODAL_ID + "-image-file");
    if (imageBtn && imageFile) {
      imageBtn.addEventListener("click", function () { imageFile.click(); });
      imageFile.addEventListener("change", function () {
        if (imageFile.files && imageFile.files[0]) {
          insertImageFromFile(imageFile.files[0]);
          imageFile.value = "";
        }
      });
    }

    // Minimap: fixed-size overlay canvas, click/drag to navigate.
    const minimap = $(MODAL_ID + "-minimap");
    if (minimap) {
      minimap.width = 180;
      minimap.height = 120;
      minimap.addEventListener("pointerdown", function (e) {
        minimapPointer(e);
        var onMove = function (me) { minimapPointer(me); };
        var onUp = function () {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
    }

    document.addEventListener("keydown", onKeydown);
    document.addEventListener("keyup", onKeyup);
  }

  function onKeyup(e) {
    if (e.code === "Space") state.spaceHeld = false;
  }

  function onCanvasDblClick(e) {
    if (state.readOnly || state.closed) return;
    var p = pointerPos(e);
    var hit = hitTest(p);
    if (hit && hit.kind === "note") {
      openNotePopup(hit.id);
      return;
    }
    if (hit && hit.kind === "text") {
      beginTextEdit(hit.id);
      return;
    }
    if (hit && hit.kind === "shape") {
      // Double-clicking a shape also selects it for editing.
      selectObject(hit);
    }
  }

  function onKeydown(e) {
    if (state.closed) return;
    if (state.editingText) return; // let the inline editor handle keys
    if (e.code === "Space" && !state.readOnly) {
      state.spaceHeld = true;
    }
    if (e.key === "Escape" && !state.readOnly) {
      if (state.selection) clearSelection();
      else closeWhiteboard();
    }
    if ((e.key === "Delete" || e.key === "Backspace") && !state.readOnly && state.selection) {
      e.preventDefault();
      deleteSelection();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      undo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Z") {
      e.preventDefault();
      redo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "d" && state.selection) {
      e.preventDefault();
      duplicateSelection();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "g" && state.selection) {
      e.preventDefault();
      groupSelection();
    }
  }

  function openWhiteboard(artifact, opts) {
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Cannot open whiteboard: missing artifact.", "error");
      }
      return;
    }
    if (artifact.artifact_type && artifact.artifact_type !== "whiteboard") {
      if (typeof window.showToast === "function") {
        window.showToast("That artifact is not a whiteboard.", "info");
      }
      return;
    }

    // Standalone mode: render directly in body
    if (window.__STANDALONE__) {
      renderStandalone(artifact);
      return;
    }

    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.color = artifact.payload && artifact.payload.color ? artifact.payload.color : "#e6e6e6";
    state.lineWidth = 3;
    state.peers = new Map();
     state.strokes = [];
     state.undoStack = [];
     state.redoStack = [];
     state.participants = new Map();
     state.shapes = [];
     state.textElements = [];
     state.connectors = [];
     state.frames = [];
     state.images = [];
     state.groups = [];
     state.notes = [];
     state.multiSelection = [];
     state.marquee = null;
     state.tool = "pen";
     state.selection = null;
     state.drag = null;
     state.connectorDraft = null;
     state.editingText = null;
     state.view = { zoom: 1, panX: 0, panY: 0 };
     state.spaceHeld = false;
     state.panning = false;
     state.panStart = null;
 
     ensureModal(opts);
    if (!$(MODAL_ID)) return;

    // Update title
    const titleEl = document.querySelector("#" + MODAL_ID + " .artifact-panel-title");
    if (titleEl) titleEl.textContent = artifact.title || ("Whiteboard #" + artifact.id);

    const colorInput = $(MODAL_ID + "-color");
    if (colorInput) colorInput.value = state.color;
    const widthInput = $(MODAL_ID + "-width");
    if (widthInput) widthInput.value = String(state.lineWidth);

    state.canvas = $(MODAL_ID + "-canvas");
    state.overlay = $(MODAL_ID + "-overlay");
    state.ctx = state.canvas ? state.canvas.getContext("2d") : null;
    state.overlayCtx = state.overlay ? state.overlay.getContext("2d") : null;

    const readonlyBadge = $(MODAL_ID + "-readonly");
    if (readonlyBadge) readonlyBadge.classList.toggle("hidden", !state.readOnly);
    const saveBtn = $(MODAL_ID + "-save");
    if (saveBtn) {
      saveBtn.classList.toggle("hidden", state.readOnly);
      saveBtn.disabled = state.readOnly;
    }
    const clearBtn = $(MODAL_ID + "-clear");
    if (clearBtn) {
      clearBtn.classList.toggle("hidden", state.readOnly);
      clearBtn.disabled = state.readOnly;
    }
    const undoBtn = $(MODAL_ID + "-undo");
    if (undoBtn) undoBtn.disabled = state.readOnly;
    const redoBtn = $(MODAL_ID + "-redo");
    if (redoBtn) redoBtn.disabled = state.readOnly;
    const colorField = document.querySelector("#" + MODAL_ID + " .whiteboard-field");
    if (colorField) colorField.classList.toggle("disabled", state.readOnly);

    const statusEl = $(MODAL_ID + "-status");
    if (statusEl) {
      statusEl.textContent = state.readOnly ? "Read-only" : "Connected";
      statusEl.className = "whiteboard-status " + (state.readOnly ? "readonly" : "live");
    }

    // Show via ArtifactPanel or fallback
    if (typeof window.ArtifactPanel !== "undefined") {
      window.ArtifactPanel.openPanel(MODAL_ID);
    }

    // Size the canvases once laid out, then paint the last saved snapshot.
    requestAnimationFrame(function () {
      resizeCanvasToDisplay();
      ensureStageResizeObserver();
      loadBoardFromPayload(artifact);
      renderCursors();
      updateUndoButtons();
      updateToolButtons();
    });

    // Join the live session and ask for any newer authoritative snapshot.
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "snapshot_request", {});
    }    if (!state.readOnly) {
      startSnapshotTimer();
      startCursorReaper();
      announcePresence();
    }
  }

  function closeWhiteboard() {
    if (state.closed) return;
    if (state.snapshotTimer) {
      clearInterval(state.snapshotTimer);
      state.snapshotTimer = null;
    }
    if (state.cursorTimer) {
      clearInterval(state.cursorTimer);
      state.cursorTimer = null;
    }
    // Flush the latest board before leaving so the persisted snapshot is fresh.
    void persistSnapshot();
    leavePresence();
    closeTemplates();

    if (state.subscribed && state.artifactId) {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.unsubscribeArtifact === "function") {
        window.WebSocketManager.unsubscribeArtifact(state.artifactId);
      }
      state.subscribed = false;
    }

    state.peers = new Map();
    if (state.overlayCtx && state.overlay) {
      state.overlayCtx.clearRect(0, 0, state.overlay.width, state.overlay.height);
    }
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    stopStageResizeObserver();
    state.canvas = null;
    state.ctx = null;
    state.overlay = null;
    state.overlayCtx = null;
     state.strokes = [];
     state.undoStack = [];
     state.redoStack = [];
     state.participants = new Map();
     state.shapes = [];
     state.textElements = [];
     state.connectors = [];
     state.frames = [];
     state.images = [];
     state.groups = [];
     state.notes = [];
     state.multiSelection = [];
     state.marquee = null;
     state.tool = "pen";
     state.selection = null;
     state.drag = null;
     state.connectorDraft = null;
     state.editingText = null;

     if (typeof window.ArtifactPanel !== "undefined") {
      window.ArtifactPanel.closePanel(MODAL_ID);
    } else {
      var fallback = $(MODAL_ID);
      if (fallback && fallback.parentNode) fallback.parentNode.removeChild(fallback);
    }
  }

  // ---- Standalone mode --------------------------------------------------

  function renderStandalone(artifact) {
    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.color = "#e6e6e6";
    state.lineWidth = 3;
    state.peers = new Map();
     state.strokes = [];
     state.undoStack = [];
     state.redoStack = [];
     state.participants = new Map();
     state.shapes = [];
     state.textElements = [];
     state.connectors = [];
     state.frames = [];
     state.images = [];
     state.groups = [];
     state.notes = [];
     state.multiSelection = [];
     state.marquee = null;
     state.tool = "pen";
     state.selection = null;
     state.drag = null;
     state.connectorDraft = null;
     state.editingText = null;
 
     document.body.innerHTML =
      '<div style="display:flex;flex-direction:column;height:100vh;background:#0e0e15;">' +
        '<div class="whiteboard-toolbar" style="padding:8px 12px;background:#16161f;border-bottom:1px solid #2a2a36;display:flex;align-items:center;gap:12px;flex-shrink:0;">' +
          '<div class="whiteboard-field">' +
            '<label for="' + MODAL_ID + '-color-std"><i class="ph ph-palette"></i></label>' +
            '<input type="color" id="' + MODAL_ID + '-color-std" value="#e6e6e6">' +
          '</div>' +
          '<div class="whiteboard-field">' +
            '<label for="' + MODAL_ID + '-width-std"><i class="ph ph-circle"></i></label>' +
            '<input type="range" id="' + MODAL_ID + '-width-std" min="1" max="20" value="3">' +
          '</div>' +
          '<button id="' + MODAL_ID + '-tool-pen-std" class="whiteboard-tool-btn active" title="Pen"><i class="ph ph-pencil-simple"></i></button>' +
          '<button id="' + MODAL_ID + '-tool-select-std" class="whiteboard-tool-btn" title="Select / move / resize"><i class="ph ph-cursor"></i></button>' +
          '<button id="' + MODAL_ID + '-tool-connector-std" class="whiteboard-tool-btn" title="Connector"><i class="ph ph-arrows-left-right"></i></button>' +
          '<button id="' + MODAL_ID + '-tool-frame-std" class="whiteboard-tool-btn" title="Frame / section"><i class="ph ph-frame-corners"></i></button>' +
          '<button id="' + MODAL_ID + '-undo-std" class="whiteboard-tool-btn" title="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
          '<button id="' + MODAL_ID + '-redo-std" class="whiteboard-tool-btn" title="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
          '<button id="' + MODAL_ID + '-clear-std" class="whiteboard-tool-btn" title="Clear"><i class="ph ph-trash"></i></button>' +
          '<button id="' + MODAL_ID + '-save-std" class="whiteboard-tool-btn" title="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
          '<button id="' + MODAL_ID + '-export-png-std" class="whiteboard-tool-btn" title="Export PNG"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-export-jpeg-std" class="whiteboard-tool-btn" title="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-export-svg-std" class="whiteboard-tool-btn" title="Export SVG"><i class="ph ph-bezier-curve"></i></button>' +
          '<button id="' + MODAL_ID + '-print-std" class="whiteboard-tool-btn" title="Print"><i class="ph ph-printer"></i></button>' +
          '<input type="file" id="' + MODAL_ID + '-import-file-std" accept=".plexiboard" style="display:none">' +
          '<button id="' + MODAL_ID + '-import-std" class="whiteboard-tool-btn" title="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
          '<button id="' + MODAL_ID + '-templates-btn-std" class="whiteboard-tool-btn" title="Templates"><i class="ph ph-shapes"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-out" class="whiteboard-tool-btn" title="Zoom out"><i class="ph ph-minus"></i></button>' +
          '<span class="whiteboard-zoom-level" id="' + MODAL_ID + '-zoom-level">100%</span>' +
          '<button id="' + MODAL_ID + '-zoom-in" class="whiteboard-tool-btn" title="Zoom in"><i class="ph ph-plus"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-reset" class="whiteboard-tool-btn" title="Reset view"><i class="ph ph-crosshair"></i></button>' +
          '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
          '<span style="flex:1;"></span>' +
          '<span class="whiteboard-status live" id="' + MODAL_ID + '-status-std">Connected</span>' +
        '</div>' +
        '<div class="whiteboard-toolbar whiteboard-toolbar-arrange" style="padding:6px 12px;background:#16161f;border-bottom:1px solid #2a2a36;display:flex;align-items:center;gap:8px;flex-shrink:0;">' +
          '<button id="' + MODAL_ID + '-group-std" class="whiteboard-tool-btn" title="Group selection"><i class="ph ph-copy-simple"></i></button>' +
          '<button id="' + MODAL_ID + '-ungroup-std" class="whiteboard-tool-btn" title="Ungroup"><i class="ph ph-scissors"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<button id="' + MODAL_ID + '-align-left-std" class="whiteboard-tool-btn" title="Align left"><i class="ph ph-text-align-left"></i></button>' +
          '<button id="' + MODAL_ID + '-align-center-std" class="whiteboard-tool-btn" title="Align center"><i class="ph ph-text-align-center"></i></button>' +
          '<button id="' + MODAL_ID + '-align-right-std" class="whiteboard-tool-btn" title="Align right"><i class="ph ph-text-align-right"></i></button>' +
          '<button id="' + MODAL_ID + '-align-top-std" class="whiteboard-tool-btn" title="Align top"><i class="ph ph-text-align-justify"></i></button>' +
          '<button id="' + MODAL_ID + '-align-middle-std" class="whiteboard-tool-btn" title="Align middle"><i class="ph ph-rows"></i></button>' +
          '<button id="' + MODAL_ID + '-align-bottom-std" class="whiteboard-tool-btn" title="Align bottom"><i class="ph ph-text-align-bottom"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<button id="' + MODAL_ID + '-distribute-h-std" class="whiteboard-tool-btn" title="Distribute horizontally"><i class="ph ph-columns"></i></button>' +
          '<button id="' + MODAL_ID + '-distribute-v-std" class="whiteboard-tool-btn" title="Distribute vertically"><i class="ph ph-rows"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<button id="' + MODAL_ID + '-duplicate-std" class="whiteboard-tool-btn" title="Duplicate (Ctrl+D)"><i class="ph ph-copy"></i></button>' +
          '<button id="' + MODAL_ID + '-front-std" class="whiteboard-tool-btn" title="Bring to front"><i class="ph ph-arrow-elbow-down-right"></i></button>' +
          '<button id="' + MODAL_ID + '-back-std" class="whiteboard-tool-btn" title="Send to back"><i class="ph ph-arrow-elbow-up-left"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<input type="file" id="' + MODAL_ID + '-image-file-std" accept="image/*" style="display:none">' +
          '<button id="' + MODAL_ID + '-image-std" class="whiteboard-tool-btn" title="Embed image"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-minimap-btn-std" class="whiteboard-tool-btn active" title="Toggle minimap"><i class="ph ph-map-trifold"></i></button>' +
          '<span class="whiteboard-hint">Shift+click / drag: multi-select</span>' +
        '</div>' +
        '<div style="flex:1;position:relative;min-height:0;">' +
          '<canvas id="' + MODAL_ID + '-canvas" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair;"></canvas>' +
          '<canvas id="' + MODAL_ID + '-overlay" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>' +
          '<canvas id="' + MODAL_ID + '-minimap" class="whiteboard-minimap"></canvas>' +
        '</div>' +
      '</div>';

    document.title = (artifact.title || "Whiteboard") + " - Plexichat";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    state.canvas = $(MODAL_ID + "-canvas");
    state.overlay = $(MODAL_ID + "-overlay");
    state.ctx = state.canvas ? state.canvas.getContext("2d") : null;
    state.overlayCtx = state.overlay ? state.overlay.getContext("2d") : null;

    const colorInput = $(MODAL_ID + "-color-std");
    if (colorInput) {
      colorInput.addEventListener("input", function () {
        state.color = colorInput.value;
      });
    }
    const widthInput = $(MODAL_ID + "-width-std");
    if (widthInput) {
      widthInput.addEventListener("input", function () {
        state.lineWidth = Number(widthInput.value) || 3;
      });
    }

    // Standalone tool buttons.
    TOOLS.forEach(function (tool) {
      var btn = $(MODAL_ID + "-tool-" + tool.id + "-std");
      if (btn) btn.addEventListener("click", function () { selectTool(tool.id); });
    });

    $(MODAL_ID + "-undo-std").addEventListener("click", undo);
    $(MODAL_ID + "-redo-std").addEventListener("click", redo);
    $(MODAL_ID + "-clear-std").addEventListener("click", function () {
      if (state.readOnly) return;
      if (state.ctx) {
        state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
      }
       state.strokes = [];
       state.undoStack = [];
       state.redoStack = [];
       state.shapes = [];
       state.textElements = [];
       state.connectors = [];
       state.frames = [];
       state.images = [];
       state.groups = [];
       state.notes = [];
       clearSelection();
       updateUndoButtons();
       void persistSnapshot();
    });
     $(MODAL_ID + "-save-std").addEventListener("click", function () { void persistSnapshot(); });

     var templatesStdBtn = $(MODAL_ID + "-templates-btn-std");
     if (templatesStdBtn) {
       templatesStdBtn.addEventListener("click", function () {
         // Standalone uses a ``-std``-suffixed anchor; reuse the shared panel.
         toggleTemplates();
       });
     }

     const exportPngStdBtn = $(MODAL_ID + "-export-png-std");
     if (exportPngStdBtn) exportPngStdBtn.addEventListener("click", exportWhiteboardPNG);

     const exportJpegStdBtn = $(MODAL_ID + "-export-jpeg-std");
     if (exportJpegStdBtn) exportJpegStdBtn.addEventListener("click", exportWhiteboardJPEG);

     const exportSvgStdBtn = $(MODAL_ID + "-export-svg-std");
     if (exportSvgStdBtn) exportSvgStdBtn.addEventListener("click", exportWhiteboardSVG);

     const printStdBtn = $(MODAL_ID + "-print-std");
     if (printStdBtn) printStdBtn.addEventListener("click", exportWhiteboardPDF);

     const importStdBtn = $(MODAL_ID + "-import-std");
     const importFileStd = $(MODAL_ID + "-import-file-std");
     if (importStdBtn && importFileStd) {
       importStdBtn.addEventListener("click", function () { importFileStd.click(); });
       importFileStd.addEventListener("change", function () {
         if (importFileStd.files && importFileStd.files[0]) {
           loadPlexiboardFile(importFileStd.files[0]);
           importFileStd.value = "";
         }
       });
     }

     state.canvas.addEventListener("pointerdown", beginStroke);
    state.canvas.addEventListener("pointermove", extendStroke);
    window.addEventListener("pointerup", endStroke);
    state.canvas.addEventListener("pointerleave", endStroke);
    state.canvas.addEventListener("wheel", onWheel, { passive: false });
    state.canvas.addEventListener("dblclick", onCanvasDblClick);

    const zoomInStd = $(MODAL_ID + "-zoom-in");
    const zoomOutStd = $(MODAL_ID + "-zoom-out");
    const zoomResetStd = $(MODAL_ID + "-zoom-reset");
    if (zoomInStd) zoomInStd.addEventListener("click", function () {
      const rect = state.canvas ? state.canvas.getBoundingClientRect() : { width: 0, height: 0 };
      zoomAt(1.2, rect.width / 2, rect.height / 2);
    });
    if (zoomOutStd) zoomOutStd.addEventListener("click", function () {
      const rect = state.canvas ? state.canvas.getBoundingClientRect() : { width: 0, height: 0 };
      zoomAt(1 / 1.2, rect.width / 2, rect.height / 2);
    });
    if (zoomResetStd) zoomResetStd.addEventListener("click", resetView);

    // Standalone arrange / transform wiring.
    var sGroup = $(MODAL_ID + "-group-std");
    if (sGroup) sGroup.addEventListener("click", groupSelection);
    var sUngroup = $(MODAL_ID + "-ungroup-std");
    if (sUngroup) sUngroup.addEventListener("click", ungroupSelection);
    [
      ["-align-left-std", "left"],
      ["-align-center-std", "center"],
      ["-align-right-std", "right"],
      ["-align-top-std", "top"],
      ["-align-middle-std", "middle"],
      ["-align-bottom-std", "bottom"],
    ].forEach(function (pair) {
      var b = $(MODAL_ID + pair[0]);
      if (b) b.addEventListener("click", function () { alignSelection(pair[1]); });
    });
    var sDistH = $(MODAL_ID + "-distribute-h-std");
    if (sDistH) sDistH.addEventListener("click", function () { distributeSelection("horizontal"); });
    var sDistV = $(MODAL_ID + "-distribute-v-std");
    if (sDistV) sDistV.addEventListener("click", function () { distributeSelection("vertical"); });
    var sDup = $(MODAL_ID + "-duplicate-std");
    if (sDup) sDup.addEventListener("click", duplicateSelection);
    var sFront = $(MODAL_ID + "-front-std");
    if (sFront) sFront.addEventListener("click", bringToFront);
    var sBack = $(MODAL_ID + "-back-std");
    if (sBack) sBack.addEventListener("click", sendToBack);
    var sMiniBtn = $(MODAL_ID + "-minimap-btn-std");
    if (sMiniBtn) sMiniBtn.addEventListener("click", toggleMinimap);
    var sImgBtn = $(MODAL_ID + "-image-std");
    var sImgFile = $(MODAL_ID + "-image-file-std");
    if (sImgBtn && sImgFile) {
      sImgBtn.addEventListener("click", function () { sImgFile.click(); });
      sImgFile.addEventListener("change", function () {
        if (sImgFile.files && sImgFile.files[0]) {
          insertImageFromFile(sImgFile.files[0]);
          sImgFile.value = "";
        }
      });
    }
    var sMinimap = $(MODAL_ID + "-minimap");
    if (sMinimap) {
      sMinimap.width = 180;
      sMinimap.height = 120;
      sMinimap.addEventListener("pointerdown", function (e) {
        minimapPointer(e);
        var onMove = function (me) { minimapPointer(me); };
        var onUp = function () {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
    }

    document.addEventListener("keydown", onKeydown);
    document.addEventListener("keyup", onKeyup);

    requestAnimationFrame(function () {
      resizeCanvasToDisplay();
      loadBoardFromPayload(artifact);
      renderCursors();
      updateUndoButtons();
      updateZoomLabel();
      updateToolButtons();
      renderMinimap();
    });

    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "snapshot_request", {});
    }    if (!state.readOnly) {
      startSnapshotTimer();
      startCursorReaper();
      announcePresence();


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
      pane.classList.remove("hidden");
      const toggle = $("artifacts-toggle-btn");
      if (toggle) toggle.classList.add("active");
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
