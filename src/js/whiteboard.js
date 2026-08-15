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
    // Roster of participants (announced via presence ops) and the shapes/text
    // elements inserted from the template library (rendered above strokes).
    participants: new Map(),
    shapes: [],
    textElements: [],
    templatesOpen: false,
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
      text_elements: state.textElements || [],
      shapes: state.shapes || [],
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
        state.strokes = board.strokes.slice();
        state.undoStack = [];
        state.redoStack = [];
      } else {
        // Rebuild strokes from canvas (legacy — no stroke data, canvas only)
        state.strokes = [];
      }
      state.shapes = Array.isArray(board.shapes) ? board.shapes : [];
      state.textElements = Array.isArray(board.text_elements) ? board.text_elements : [];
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
          state.strokes = board.strokes.slice();
          state.undoStack = [];
          state.redoStack = [];
        } else {
          state.strokes = [];
        }
        state.shapes = Array.isArray(board.shapes) ? board.shapes : [];
        state.textElements = Array.isArray(board.text_elements) ? board.text_elements : [];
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
    // Keep the persisted stroke list in sync so an undone stroke does not
    // resurrect after reload: the snapshot serializes ``state.strokes``, which
    // must always reflect exactly what is visible.
    const idx = state.strokes.indexOf(stroke);
    if (idx !== -1) state.strokes.splice(idx, 1);
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

  function redo() {
    if (state.readOnly || state.redoStack.length === 0) return;
    const stroke = state.redoStack.pop();
    state.undoStack.push(stroke);
    state.strokes.push(stroke);
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

function replayStrokes() {
      if (!state.ctx || !state.canvas) return;
      const dpr = window.devicePixelRatio || 1;
      state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
      state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
     renderTextElements();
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
    { id: "arrow", label: "Arrow", icon: "ph-arrow-right" },
    { id: "line", label: "Line", icon: "ph-minus" },
    { id: "text", label: "Text", icon: "ph-text-t" },
    { id: "flow", label: "Flow start", icon: "ph-flower" },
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
          '<button id="' + MODAL_ID + '-templates-btn" class="whiteboard-tool-btn" title="Templates"><i class="ph ph-shapes"></i></button>' +
          '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
          '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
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
            '<button id="' + MODAL_ID + '-templates-btn" class="whiteboard-tool-btn" title="Templates"><i class="ph ph-shapes"></i></button>' +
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
     state.participants = new Map();
     state.shapes = [];
     state.textElements = [];
 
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
          '<button id="' + MODAL_ID + '-templates-btn-std" class="whiteboard-tool-btn" title="Templates"><i class="ph ph-shapes"></i></button>' +
          '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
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
