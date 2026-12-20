// Extracted verbatim from whiteboard.js (lines 1784-2085)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

import {
  sanitizeRemoteStroke,
  sanitizeRemoteShape,
  sanitizeRemoteText,
  sanitizeRemoteConnector,
  sanitizeRemoteFrame,
  sanitizeRemoteCollaborator,
  sanitizeRemoteGroup,
  safeCollaboratorId,
  MAX_REMOTE_COLLABORATORS,
  MAX_REMOTE_GROUPS,
  REMOTE_LIMITS,
} from "./remote.js";

export function createCollab(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  function drawRemoteStroke(...a) { return ctx.drawRemoteStroke(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const SNAPSHOT_INTERVAL_MS = ctx.SNAPSHOT_INTERVAL_MS;
  const CURSOR_THROTTLE_MS = ctx.CURSOR_THROTTLE_MS;
  const MAX_CURSORS_AGE_MS = ctx.MAX_CURSORS_AGE_MS;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function currentUserName(...a) { return ctx.currentUserName(...a); }
  function colorForPeer(...a) { return ctx.colorForPeer(...a); }
  function applySnapshotDataUrl(...a) { return ctx.applySnapshotDataUrl(...a); }
  function serializeBoard(...a) { return ctx.serializeBoard(...a); }
  function loadBoardFromPayload(...a) { return ctx.loadBoardFromPayload(...a); }
  function applyView(...a) { return ctx.applyView(...a); }
  function shapeById(...a) { return ctx.shapeById(...a); }
  function applyRemoteTemplate(...a) { return ctx.applyRemoteTemplate(...a); }
  function applyRemoteImage(...a) { return ctx.applyRemoteImage(...a); }
  function applyRemoteNote(...a) { return ctx.applyRemoteNote(...a); }

  // ---- Live cursors ------------------------------------------------------

  function sendCursor(pos) {
    const now = Date.now();
    if (now - state.lastCursorSent < CURSOR_THROTTLE_MS) return;
    state.lastCursorSent = now;
    try {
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
    } catch (error) {
      console.warn("[Whiteboard] sendArtifactOp failed:", error);
    }
  }

  // Both collaborator maps are keyed by server/peer-provided ids. A flood of
  // unique ids used to grow them without limit, and each new cursor also
  // forced a full O(n) redraw. Drop stale entries first (the 1s reaper may not
  // have run yet), then refuse new ids once the cap is reached. Existing peers
  // are always updated so a busy board stays usable at the cap.
  function pruneStaleCollaborators(map) {
    const now = Date.now();
    map.forEach((peer, id) => {
      if (now - peer.ts > MAX_CURSORS_AGE_MS) map.delete(id);
    });
  }

  function applyRemoteCursor(op) {
    const actorId = op && op.actor_id == null ? op.user_id : op && op.actor_id;
    const id = safeCollaboratorId(actorId);
    if (!id) return;
    const peer = sanitizeRemoteCollaborator(op, id, colorForPeer(id));
    if (!peer) return;
    pruneStaleCollaborators(state.peers);
    const now = Date.now();
    const existing = state.peers.get(peer.id);
    if (existing) {
      existing.x = peer.x;
      existing.y = peer.y;
      existing.color = peer.color;
      existing.name = peer.name;
      existing.ts = now;
    } else if (state.peers.size < MAX_REMOTE_COLLABORATORS) {
      state.peers.set(peer.id, {
        x: peer.x, y: peer.y, color: peer.color, name: peer.name, ts: now,
      });
    } else {
      return;
    }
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

  // Announce a failed snapshot flush. The announcement itself reads/calls
  // the window.showToast global, so a throwing accessor or toast must be
  // swallowed here: persistSnapshot is void-called by the snapshot timer
  // and autosave callers, and a rejection there would lose the
  // stay-dirty-for-retry contained below.
  function announceSaveFailure(detail) {
    try {
      if (typeof window.showToast === "function") {
        window.showToast("Whiteboard save failed: " + detail, "error");
      }
    } catch { /* best-effort announcement; the board stays dirty */ }
  }

  async function persistSnapshot() {
    if (state.readOnly || !state.artifactId || state.closed) return;
    // Skip when nothing changed since the last flush: serializing the canvas
    // to a full PNG data URL and uploading it is expensive, so idle boards
    // must not re-upload an identical snapshot every interval.
    if (!state.dirty) return;
    // A flush can outlive the board that started it: closeWhiteboard() fires
    // one and returns, and the board can be reopened while the upload is still
    // in flight. Capture the generation so the continuation only commits to
    // the board it serialized instead of the reopened one.
    const generation = state.boardGeneration;
    // Serializing and copying the prior payload can throw (a board
    // encode failure, a hostile payload getter during the copy), and
    // the PlexiAPI capability check itself can throw (a throwing
    // window/updateArtifact accessor); treat all of those like the
    // transport failure below — toast, stay dirty, and never reject
    // into the void-called snapshot flush.
    try {
      const boardData = serializeBoard(state.artifact);
      if (!boardData) return;
      const payload = Object.assign(
        {},
        (state.artifact && state.artifact.payload) || {},
        { board: boardData },
      );
      if (typeof window.PlexiAPI !== "undefined" &&
          typeof window.PlexiAPI.updateArtifact === "function") {
        let res;
        try {
          res = await window.PlexiAPI.updateArtifact(state.artifactId, {
            payload: payload,
          });
        } catch (err) {
          // A transport failure (offline, DNS, abort) rejects rather than
          // returning {error}. Keep `dirty` set so the next autosave retries the
          // board, and surface the failure instead of an unhandled rejection.
          announceSaveFailure((err && err.message) || "network error");
          return;
        }
        if (res && res.error) {
          announceSaveFailure(res.error.message || "error");
          return;
        }
        if (generation === state.boardGeneration && state.artifact) {
          state.artifact.payload = payload;
        }
      }
    } catch (err) {
      // Reading err.message can itself throw (a hostile error shape from
      // an accessor or a first-level getter fallthrough); keep the
      // fallback detail rather than rejecting into the void-called flush.
      let detail = "network error";
      try {
        detail = (err && err.message) || "network error";
      } catch { /* hostile error shape; keep the fallback detail */ }
      announceSaveFailure(detail);
      return;
    }
    // Only the board that adjudicated this flush may clear its flag; a reopen
    // during the await leaves the new board's dirty (edit) state alone.
    if (generation === state.boardGeneration) state.dirty = false;
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(() => void persistSnapshot(), SNAPSHOT_INTERVAL_MS);
  }

  // ---- Remote op application --------------------------------------------

  // Send a whiteboard op to other subscribers (single, shared helper).
  function broadcastOp(opType, payload) {
    if (state.readOnly) return;
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.sendArtifactOp === "function") {
        window.WebSocketManager.sendArtifactOp(state.artifactId, opType, payload);
      }
    } catch (error) {
      console.warn("[Whiteboard] sendArtifactOp failed:", error);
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

  // Live ops are untrusted: a peer must not be able to push unbounded or
  // malformed objects straight into board state the way a crafted import
  // cannot. Every object is sanitized first, and new objects are only added
  // while the collection is below its (import-parity) ceiling.
  function applyRemoteShapeUpdate(op) {
    var clean = sanitizeRemoteShape(op && op.shape);
    if (!clean) return;
    var existing = shapeById(clean.id);
    if (existing) Object.assign(existing, clean);
    else if (state.shapes.length < REMOTE_LIMITS.shapes) state.shapes.push(clean);
    replayStrokes();
  }

  function applyRemoteTextUpdate(op) {
    var clean = sanitizeRemoteText(op && op.text);
    if (!clean) return;
    var existing = state.textElements.find(function (x) { return x.id === clean.id; });
    if (existing) Object.assign(existing, clean);
    else if (state.textElements.length < REMOTE_LIMITS.textElements) state.textElements.push(clean);
    replayStrokes();
  }

  function applyRemoteConnector(op) {
    var clean = sanitizeRemoteConnector(op && op.connector);
    if (!clean) return;
    var existing = state.connectors.find(function (x) { return x.id === clean.id; });
    if (existing) Object.assign(existing, clean);
    else if (state.connectors.length < REMOTE_LIMITS.connectors) state.connectors.push(clean);
    replayStrokes();
  }

  function applyRemoteFrame(op) {
    var clean = sanitizeRemoteFrame(op && op.frame);
    if (!clean) return;
    var existing = state.frames.find(function (x) { return x.id === clean.id; });
    if (existing) Object.assign(existing, clean);
    else if (state.frames.length < REMOTE_LIMITS.frames) state.frames.push(clean);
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
    // `childIds` must be an array before it can be searched. Remote groups are
    // sanitized on ingest, but a group already in state from an older frame
    // could be malformed; skip it instead of throwing out of this handler.
    state.groups = state.groups.filter(function (g) {
      return Array.isArray(g && g.childIds) && g.childIds.indexOf(op.id) === -1;
    });
    replayStrokes();
  }

  function handleRemoteOp(artifactId, actorId, op) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!op || !op.op_type) return;
    // Ack protocol defense-in-depth: an op carrying THIS tab's WS client_id
    // is our own edit echoed back - never re-apply it (mirrors
    // ArtifactEditor.handleRemoteOp).
    var wsClientId = window.WebSocketManager && window.WebSocketManager.clientId;
    if (
      op.client_id != null &&
      wsClientId &&
      String(op.client_id) === String(wsClientId)
    ) {
      return;
    }
    if (op.op_type === "stroke") {
      var stroke = sanitizeRemoteStroke(op, actorId);
      if (!stroke) return;
      drawRemoteStroke(stroke);
      // Keep persisted strokes within the same ceiling as an imported board;
      // the stroke still renders transiently, it just is not accumulated.
      if (state.strokes.length < REMOTE_LIMITS.strokes) {
        state.strokes.push(stroke);
      }
    } else if (op.op_type === "cursor") {
      applyRemoteCursor(op);
    } else if (op.op_type === "presence") {
      applyRemotePresence(actorId, op);
    } else if (op.op_type === "presence_leave") {
      var leaveId = safeCollaboratorId(op.actor_id != null ? op.actor_id : actorId);
      if (!leaveId) return;
      state.participants.delete(leaveId);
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
        // Untrusted like every other element op: cap the number of groups and
        // sanitize each record so one peer cannot flood every viewer with
        // huge childIds arrays or wedge later delete/marquee handlers with a
        // non-array childIds.
        state.groups = op.groups
          .slice(0, MAX_REMOTE_GROUPS)
          .map(sanitizeRemoteGroup)
          .filter(Boolean);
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
    var rawId = op && op.actor_id != null ? op.actor_id : actorId;
    var id = safeCollaboratorId(rawId);
    if (!id) return;
    var peer = sanitizeRemoteCollaborator(op, id, colorForPeer(id));
    if (!peer) return;
    pruneStaleCollaborators(state.participants);
    if (!state.participants.has(peer.id) &&
        state.participants.size >= MAX_REMOTE_COLLABORATORS) return;
    state.participants.set(peer.id, {
      name: peer.name,
      // `renderParticipants` writes this to `style.background`; the sanitizer
      // only lets hex/rgb colours through, never a url()/expression string.
      color: peer.color,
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
    // Presence frames are replayed on reconnect and a re-announce only bumps
    // `ts`; the visible chips are a pure function of the roster (name + colour).
    // The strip used to be torn down and rebuilt on every frame even when the
    // same people were still present. JSON-encode the visible fields (never a
    // delimiter join, so a crafted name cannot collide with a different
    // roster), keep the key on the host so it cannot leak between boards, and
    // let an external clear (childElementCount === 0) force a rebuild.
    var signature = JSON.stringify(Array.from(state.participants, function (entry) {
      return [String(entry[0]), String(entry[1].name), String(entry[1].color)];
    }));
    if (host._participantRenderKey === signature && host.childElementCount > 0) return;
    host._participantRenderKey = signature;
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
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.sendArtifactOp === "function") {
        var id = currentUserId();
        window.WebSocketManager.sendArtifactOp(state.artifactId, "presence", {
          name: currentUserName(),
          color: colorForPeer(id),
          actor_id: id,
        });
      }
    } catch (error) {
      console.warn("[Whiteboard] sendArtifactOp failed:", error);
    }
  }

  function leavePresence() {
    if (!state.artifactId) return;
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.sendArtifactOp === "function") {
        window.WebSocketManager.sendArtifactOp(state.artifactId, "presence_leave", {
          actor_id: currentUserId(),
        });
      }
    } catch (error) {
      console.warn("[Whiteboard] sendArtifactOp failed:", error);
    }
  }


  return {
    sendCursor,
    applyRemoteCursor,
    renderCursors,
    startCursorReaper,
    persistSnapshot,
    startSnapshotTimer,
    broadcastOp,
    broadcastMutation,
    applyRemoteShapeUpdate,
    applyRemoteTextUpdate,
    applyRemoteConnector,
    applyRemoteFrame,
    applyRemoteDelete,
    handleRemoteOp,
    handleRemoteSync,
    applyRemotePresence,
    renderParticipants,
    announcePresence,
    leavePresence,
  };
}
