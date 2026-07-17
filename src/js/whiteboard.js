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
 * The persisted snapshot lives in the artifact payload (`payload.snapshot`), the
 * live stroke/cursor ops stream over the WebSocket, and periodic snapshots are
 * flushed back via `PlexiAPI.updateArtifact` so a reopened whiteboard restores
 * the last saved board. The whiteboard is gated by the `artifacts_whiteboard`
 * capability: when it is not `available`, the create affordance is disabled and
 * the capability notice is shown (mirroring the artifacts pane pattern). It is
 * read-only when the user lacks the `artifact.edit` permission.
 *
 * Entry points (called by the artifacts pane / G12 create flow):
 *   window.openWhiteboard(artifact)
 *   window.createWhiteboard(scope?)
 */

var WhiteboardManager = (function () {
  "use strict";

  const MODAL_ID = "whiteboard-modal";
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
    snapshotTimer: null,
    cursorTimer: null,
    lastCursorSent: 0,
    peers: new Map(),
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

  function drawSegment(stroke, from, to) {
    if (!state.ctx) return;
    state.ctx.strokeStyle = stroke.color || "#e6e6e6";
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
    state.ctx.strokeStyle = stroke.color || "#b78bff";
    state.ctx.lineWidth = stroke.width || 3;
    state.ctx.beginPath();
    state.ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      state.ctx.lineTo(pts[i].x, pts[i].y);
    }
    state.ctx.stroke();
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
    const dataUrl = serializeCanvas(state.canvas);
    if (!dataUrl) return;
    const payload = Object.assign(
      {},
      (state.artifact && state.artifact.payload) || {},
      { snapshot: dataUrl },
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
    } else if (op.op_type === "cursor") {
      applyRemoteCursor(op);
    }
  }

  function handleRemoteSync(artifactId, snapshot) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!snapshot) return;
    if (snapshot.payload && snapshot.payload.snapshot) {
      applySnapshotDataUrl(snapshot.payload.snapshot);
      if (state.artifact) state.artifact.payload = snapshot.payload;
    } else if (typeof snapshot.snapshot === "string") {
      applySnapshotDataUrl(snapshot.snapshot);
    }
  }

  // ---- Modal lifecycle ---------------------------------------------------

  function ensureModal() {
    if ($(MODAL_ID)) return;
    const modal = document.createElement("div");
    modal.id = MODAL_ID;
    modal.className = "modal whiteboard-modal hidden";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Collaborative whiteboard");
    modal.innerHTML = `
      <div class="modal-overlay" data-close></div>
      <div class="modal-content whiteboard-content">
        <div class="modal-header whiteboard-header">
          <div class="whiteboard-title-wrap">
            <i class="ph ph-chalkboard"></i>
            <h2 id="${MODAL_ID}-title">Whiteboard</h2>
          </div>
          <div class="whiteboard-header-actions">
            <span id="${MODAL_ID}-status" class="whiteboard-status"></span>
            <button id="${MODAL_ID}-clear" class="btn btn-secondary btn-sm" type="button" title="Clear board">
              <i class="ph ph-eraser"></i> Clear
            </button>
            <button id="${MODAL_ID}-save" class="btn btn-primary btn-sm" type="button" title="Save now">
              <i class="ph ph-floppy-disk"></i> Save
            </button>
            <button class="icon-btn" data-close title="Close"><i class="ph ph-x"></i></button>
          </div>
        </div>
        <div class="whiteboard-toolbar">
          <label class="whiteboard-field">
            <span>Color</span>
            <input id="${MODAL_ID}-color" type="color" value="#e6e6e6" />
          </label>
          <label class="whiteboard-field">
            <span>Width</span>
            <input id="${MODAL_ID}-width" type="range" min="1" max="24" value="3" />
          </label>
        </div>
        <div class="whiteboard-stage">
          <canvas id="${MODAL_ID}-canvas" class="whiteboard-canvas"></canvas>
          <canvas id="${MODAL_ID}-overlay" class="whiteboard-overlay"></canvas>
          <div id="${MODAL_ID}-readonly" class="whiteboard-readonly-badge hidden">
            <i class="ph ph-lock"></i> Read-only
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const saveBtn = modal.querySelector("#" + MODAL_ID + "-save");
    if (saveBtn) saveBtn.addEventListener("click", () => void persistSnapshot());

    const clearBtn = modal.querySelector("#" + MODAL_ID + "-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (state.readOnly) {
          if (typeof window.showToast === "function") {
            window.showToast("This whiteboard is read-only.", "info");
          }
          return;
        }
        if (state.ctx) {
          state.ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
        }
        void persistSnapshot();
      });
    }

    const overlay = modal.querySelector(".modal-overlay");
    if (overlay) overlay.addEventListener("click", () => closeWhiteboard());

    modal.querySelectorAll("[data-close]").forEach((b) =>
      b.addEventListener("click", () => closeWhiteboard()),
    );

    const colorInput = modal.querySelector("#" + MODAL_ID + "-color");
    if (colorInput) {
      colorInput.addEventListener("input", () => {
        state.color = colorInput.value;
        sendCursor(pointerPosFromStored());
      });
    }
    const widthInput = modal.querySelector("#" + MODAL_ID + "-width");
    if (widthInput) {
      widthInput.addEventListener("input", () => {
        state.lineWidth = Number(widthInput.value) || 3;
      });
    }

    const canvas = modal.querySelector("#" + MODAL_ID + "-canvas");
    if (canvas) {
      canvas.addEventListener("pointerdown", beginStroke);
      canvas.addEventListener("pointermove", extendStroke);
      window.addEventListener("pointerup", endStroke);
      canvas.addEventListener("pointerleave", endStroke);
    }

    document.addEventListener("keydown", onKeydown);
  }

  function pointerPosFromStored() {
    return { x: 0, y: 0 };
  }

  function onKeydown(e) {
    if (state.closed) return;
    if (e.key === "Escape" && !state.readOnly) {
      closeWhiteboard();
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

    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.color = "#e6e6e6";
    state.lineWidth = 3;
    state.peers = new Map();

    ensureModal();
    const modal = $(MODAL_ID);
    if (!modal) return;

    const titleEl = $(MODAL_ID + "-title");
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
    const colorField = modal.querySelector(".whiteboard-field");
    if (colorField) colorField.classList.toggle("disabled", state.readOnly);

    const statusEl = $(MODAL_ID + "-status");
    if (statusEl) {
      statusEl.textContent = state.readOnly ? "Read-only" : "Connected";
      statusEl.className = "whiteboard-status " + (state.readOnly ? "readonly" : "live");
    }

    modal.classList.remove("hidden");
    modal.removeAttribute("aria-hidden");

    // Focus the first focusable element for keyboard accessibility
    const firstFocusable = modal.querySelector("button, input, select, textarea, [tabindex]:not([tabindex='-1'])");
    if (firstFocusable) firstFocusable.focus();

    // Size the canvases once laid out, then paint the last saved snapshot.
    requestAnimationFrame(() => {
      resizeCanvasToDisplay();
      loadSnapshotFromPayload(artifact);
      renderCursors();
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

    const modal = $(MODAL_ID);
    if (modal) {
      modal.classList.add("hidden");
      modal.setAttribute("aria-hidden", "true");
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
    const payload = {
      snapshot: null,
      participant_count: 1,
    };
    const body = Object.assign({}, target, {
      artifact_type: "whiteboard",
      title: titled,
      summary: "Collaborative whiteboard",
      status: "live",
      payload: payload,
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
