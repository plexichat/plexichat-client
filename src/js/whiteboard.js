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
    strokes: [],
    undoStack: [],
    redoStack: [],
    snapshotTimer: null,
    cursorTimer: null,
    lastCursorSent: 0,
    peers: new Map(),
    lastPointerPos: { x: 0, y: 0 },
    remoteStrokes: [],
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
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return true; // unknown; backend enforces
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
      text_elements: [],
      shapes: [],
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
      const board = typeof boardData === "string" ? JSON.parse(boardData) : boardData;
      if (board.snapshot_png) applySnapshotDataUrl(board.snapshot_png);
      if (board.strokes && Array.isArray(board.strokes)) {
        state.strokes = board.strokes;
      } else {
        // Rebuild strokes from canvas (legacy — no stroke data, canvas only)
        state.strokes = [];
      }
    } catch {
      // Fallback to old format
      if (typeof boardData === "string" && boardData.indexOf("data:image") === 0) {
        applySnapshotDataUrl(boardData);
      } else {
        loadSnapshotFromPayload(artifact);
      }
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
        var board = JSON.parse(e.target.result);
        if (!board || typeof board !== "object") throw new Error("Invalid board data");
        if (board.snapshot_png) applySnapshotDataUrl(board.snapshot_png);
        if (board.strokes && Array.isArray(board.strokes)) {
          state.strokes = board.strokes;
        } else {
          state.strokes = [];
        }
        if (board.canvas && board.canvas.width && board.canvas.height) {
          resizeCanvasToDisplay();
        }
        if (board.metadata && board.metadata.tools_used) {
          console.log("Loaded board with tools:", board.metadata.tools_used);
        }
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
      state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      state.ctx.lineCap = "round";
      state.ctx.lineJoin = "round";
      if (prev) applySnapshotDataUrl(prev);
    } else {
      state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function pointerPos(e) {
    const rect = state.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left),
      y: (e.clientY - rect.top),
    };
  }

  function beginStroke(e) {
    if (state.readOnly || state.closed) return;
    if (e.button !== undefined && e.button !== 0) return;
    state.drawing = true;
    const p = pointerPos(e);
    state.lastPointerPos = p;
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
    if (!state.drawing || !state.currentStroke) return;
    const p = pointerPos(e);
    state.lastPointerPos = p;
    const pts = state.currentStroke.points;
    const prev = pts[pts.length - 1];
    pts.push(p);
    drawSegment(state.currentStroke, prev, p);
    sendCursor(p);
  }

  function endStroke(e) {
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
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

  function redo() {
    if (state.readOnly || state.redoStack.length === 0) return;
    const stroke = state.redoStack.pop();
    state.undoStack.push(stroke);
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

function replayStrokes() {
      if (!state.ctx || !state.canvas) return;
      const dpr = window.devicePixelRatio || 1;
      state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
      state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var allStrokes = state.undoStack.concat(state.remoteStrokes);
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
    const dpr = window.devicePixelRatio || 1;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(() => void persistSnapshot(), SNAPSHOT_INTERVAL_MS);
  }

  // ---- Remote op application --------------------------------------------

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
        state.remoteStrokes.push(remoteStroke);
      }
    } else if (op.op_type === "cursor") {
      applyRemoteCursor(op);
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

  // ---- Modal lifecycle ---------------------------------------------------

   function ensureModal() {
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
         '<button id="' + MODAL_ID + '-undo" class="whiteboard-tool-btn" title="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
         '<button id="' + MODAL_ID + '-redo" class="whiteboard-tool-btn" title="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
         '<button id="' + MODAL_ID + '-clear" class="whiteboard-tool-btn" title="Clear"><i class="ph ph-trash"></i></button>' +
          '<button id="' + MODAL_ID + '-save" class="whiteboard-tool-btn" title="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
          '<button id="' + MODAL_ID + '-export-png" class="whiteboard-tool-btn" title="Export PNG"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-export-jpeg" class="whiteboard-tool-btn" title="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-print" class="whiteboard-tool-btn" title="Print"><i class="ph ph-printer"></i></button>' +
          '<input type="file" id="' + MODAL_ID + '-import-file" accept=".plexiboard" style="display:none">' +
          '<button id="' + MODAL_ID + '-import" class="whiteboard-tool-btn" title="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
          '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
         '<span class="whiteboard-readonly-badge hidden" id="' + MODAL_ID + '-readonly"><i class="ph ph-lock"></i> Read-only</span>' +
       '</div>' +
       '<div class="whiteboard-stage">' +
         '<canvas id="' + MODAL_ID + '-canvas" class="whiteboard-canvas"></canvas>' +
         '<canvas id="' + MODAL_ID + '-overlay" class="whiteboard-overlay"></canvas>' +
       '</div>';
     window.ArtifactPanel.createPanel({
       modalId: MODAL_ID,
       title: state.artifact && state.artifact.title ? state.artifact.title : "Whiteboard",
       icon: PHOSPHOR_ICON,
       contentHtml: canvasHtml,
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
            '<button id="' + MODAL_ID + '-print" class="whiteboard-tool-btn" title="Print"><i class="ph ph-printer"></i></button>' +
            '<input type="file" id="' + MODAL_ID + '-import-file" accept=".plexiboard" style="display:none">' +
            '<button id="' + MODAL_ID + '-import" class="whiteboard-tool-btn" title="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
            '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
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
         state.remoteStrokes = [];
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
    }

    document.addEventListener("keydown", onKeydown);
  }

  function onKeydown(e) {
    if (state.closed) return;
    if (e.key === "Escape" && !state.readOnly) {
      closeWhiteboard();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      undo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Z") {
      e.preventDefault();
      redo();
    }
  }

  function openWhiteboard(artifact) {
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
     state.remoteStrokes = [];
 
     ensureModal();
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
      loadBoardFromPayload(artifact);
      renderCursors();
      updateUndoButtons();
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
    }

    if (!state.readOnly) {
      startSnapshotTimer();
      startCursorReaper();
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
    state.canvas = null;
    state.ctx = null;
    state.overlay = null;
    state.overlayCtx = null;
     state.strokes = [];
     state.undoStack = [];
     state.redoStack = [];
     state.remoteStrokes = [];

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
     state.remoteStrokes = [];
 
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
          '<button id="' + MODAL_ID + '-undo-std" class="whiteboard-tool-btn" title="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
          '<button id="' + MODAL_ID + '-redo-std" class="whiteboard-tool-btn" title="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
          '<button id="' + MODAL_ID + '-clear-std" class="whiteboard-tool-btn" title="Clear"><i class="ph ph-trash"></i></button>' +
          '<button id="' + MODAL_ID + '-save-std" class="whiteboard-tool-btn" title="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
          '<button id="' + MODAL_ID + '-export-png-std" class="whiteboard-tool-btn" title="Export PNG"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-export-jpeg-std" class="whiteboard-tool-btn" title="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-print-std" class="whiteboard-tool-btn" title="Print"><i class="ph ph-printer"></i></button>' +
          '<input type="file" id="' + MODAL_ID + '-import-file-std" accept=".plexiboard" style="display:none">' +
          '<button id="' + MODAL_ID + '-import-std" class="whiteboard-tool-btn" title="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
          '<span style="flex:1;"></span>' +
          '<span class="whiteboard-status live" id="' + MODAL_ID + '-status-std">Connected</span>' +
        '</div>' +
        '<div style="flex:1;position:relative;min-height:0;">' +
          '<canvas id="' + MODAL_ID + '-canvas" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair;"></canvas>' +
          '<canvas id="' + MODAL_ID + '-overlay" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>' +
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
       state.remoteStrokes = [];
       updateUndoButtons();
       void persistSnapshot();
    });
     $(MODAL_ID + "-save-std").addEventListener("click", function () { void persistSnapshot(); });

     const exportPngStdBtn = $(MODAL_ID + "-export-png-std");
     if (exportPngStdBtn) exportPngStdBtn.addEventListener("click", exportWhiteboardPNG);

     const exportJpegStdBtn = $(MODAL_ID + "-export-jpeg-std");
     if (exportJpegStdBtn) exportJpegStdBtn.addEventListener("click", exportWhiteboardJPEG);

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

    requestAnimationFrame(function () {
      resizeCanvasToDisplay();
      loadBoardFromPayload(artifact);
      renderCursors();
      updateUndoButtons();
    });

    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "snapshot_request", {});
    }

    if (!state.readOnly) {
      startSnapshotTimer();
      startCursorReaper();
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
