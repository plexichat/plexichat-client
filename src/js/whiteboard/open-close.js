// Extracted verbatim from whiteboard.js (lines 3335-3800)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

export function createOpenClose(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function beginStroke(...a) { return ctx.beginStroke(...a); }
  function ensureModal(...a) { return ctx.ensureModal(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  const TOOLS = ctx.TOOLS;
  function $(...a) { return ctx.$(...a); }
  function canEdit(...a) { return ctx.canEdit(...a); }
  function loadBoardFromPayload(...a) { return ctx.loadBoardFromPayload(...a); }
  function exportWhiteboardPNG(...a) { return ctx.exportWhiteboardPNG(...a); }
  function exportWhiteboardJPEG(...a) { return ctx.exportWhiteboardJPEG(...a); }
  function exportWhiteboardPDF(...a) { return ctx.exportWhiteboardPDF(...a); }
  function exportWhiteboardSVG(...a) { return ctx.exportWhiteboardSVG(...a); }
  function loadPlexiboardFile(...a) { return ctx.loadPlexiboardFile(...a); }
  function resizeCanvasToDisplay(...a) { return ctx.resizeCanvasToDisplay(...a); }
  function ensureStageResizeObserver(...a) { return ctx.ensureStageResizeObserver(...a); }
  function stopStageResizeObserver(...a) { return ctx.stopStageResizeObserver(...a); }
  function updateZoomLabel(...a) { return ctx.updateZoomLabel(...a); }
  function zoomAt(...a) { return ctx.zoomAt(...a); }
  function resetView(...a) { return ctx.resetView(...a); }
  function onWheel(...a) { return ctx.onWheel(...a); }
  function extendStroke(...a) { return ctx.extendStroke(...a); }
  function scheduleStrokeMove(...a) { return ctx.scheduleStrokeMove(...a); }
  function endStroke(...a) { return ctx.endStroke(...a); }
  function updateUndoButtons(...a) { return ctx.updateUndoButtons(...a); }
  function undo(...a) { return ctx.undo(...a); }
  function redo(...a) { return ctx.redo(...a); }
  function clearSelection(...a) { return ctx.clearSelection(...a); }
  function renderCursors(...a) { return ctx.renderCursors(...a); }
  function startCursorReaper(...a) { return ctx.startCursorReaper(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function startSnapshotTimer(...a) { return ctx.startSnapshotTimer(...a); }
  function announcePresence(...a) { return ctx.announcePresence(...a); }
  function leavePresence(...a) { return ctx.leavePresence(...a); }
  function toggleTemplates(...a) { return ctx.toggleTemplates(...a); }
  function closeTemplates(...a) { return ctx.closeTemplates(...a); }
  function selectTool(...a) { return ctx.selectTool(...a); }
  function updateToolButtons(...a) { return ctx.updateToolButtons(...a); }
  function groupSelection(...a) { return ctx.groupSelection(...a); }
  function ungroupSelection(...a) { return ctx.ungroupSelection(...a); }
  function alignSelection(...a) { return ctx.alignSelection(...a); }
  function distributeSelection(...a) { return ctx.distributeSelection(...a); }
  function bringToFront(...a) { return ctx.bringToFront(...a); }
  function sendToBack(...a) { return ctx.sendToBack(...a); }
  function duplicateSelection(...a) { return ctx.duplicateSelection(...a); }
  function insertImageFromFile(...a) { return ctx.insertImageFromFile(...a); }
  function renderMinimap(...a) { return ctx.renderMinimap(...a); }
  function minimapPointer(...a) { return ctx.minimapPointer(...a); }
  function scheduleMinimapDrag(...a) { return ctx.scheduleMinimapDrag(...a); }
  function toggleMinimap(...a) { return ctx.toggleMinimap(...a); }
  function wireMinimapKeyboard(...a) { return ctx.wireMinimapKeyboard(...a); }
  function onKeyup(...a) { return ctx.onKeyup(...a); }
  function onCanvasDblClick(...a) { return ctx.onCanvasDblClick(...a); }
  function onKeydown(...a) { return ctx.onKeydown(...a); }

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
    // A reopen is a new board generation: a snapshot flush still in flight for
    // the previous board must not commit its payload here or clear this
    // board's dirty flag. The reopened board also has nothing unsaved yet.
    state.boardGeneration = (state.boardGeneration || 0) + 1;
    state.dirty = false;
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
    // The field is visually muted in read-only mode, but the native color
    // input stayed focusable and was announced as actionable. Mirror the
    // visual state in the accessibility tree like the other read-only tool
    // controls do (native disabled + aria-disabled).
    if (colorInput) {
      colorInput.disabled = state.readOnly;
      if (state.readOnly) colorInput.setAttribute("aria-disabled", "true");
      else colorInput.removeAttribute("aria-disabled");
    }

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
    // A throwing send (or a throwing WebSocketManager accessor) must
    // not abort the open (snapshot request + timers below still run):
    // the capability check stays inside the try, and `subscribed`
    // only flips on a landed subscribe so close does not unsubscribe
    // a subscription that never reached the server.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.subscribeArtifact === "function") {
        window.WebSocketManager.subscribeArtifact(state.artifactId);
        state.subscribed = true;
      }
    } catch (error) {
      console.warn("[Whiteboard] subscribeArtifact failed:", error);
    }
    // Same hazard as the subscribe above: keep this capability check
    // inside its own try so a throwing accessor/send cannot abort the
    // open before the timers below start.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.sendArtifactOp === "function") {
        window.WebSocketManager.sendArtifactOp(state.artifactId, "snapshot_request", {});
      }
    } catch (error) {
      console.warn("[Whiteboard] sendArtifactOp failed:", error);
    }
    if (!state.readOnly) {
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
      // A throwing unsubscribe send (or accessor) must not abort
      // teardown: the flag clear below always runs, and the peer /
      // canvas / observer cleanup that follows still proceeds.
      try {
        if (typeof window.WebSocketManager !== "undefined" &&
            typeof window.WebSocketManager.unsubscribeArtifact === "function") {
          window.WebSocketManager.unsubscribeArtifact(state.artifactId);
        }
      } catch (error) {
        console.warn("[Whiteboard] unsubscribeArtifact failed:", error);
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
      '<div role="main" style="display:flex;flex-direction:column;height:100vh;background:#0e0e15;">' +
        '<div class="whiteboard-toolbar" style="padding:8px 12px;background:#16161f;border-bottom:1px solid #2a2a36;display:flex;align-items:center;gap:12px;flex-shrink:0;">' +
          '<div class="whiteboard-field">' +
            '<label for="' + MODAL_ID + '-color-std"><i class="ph ph-palette"></i></label>' +
            '<input type="color" id="' + MODAL_ID + '-color-std" aria-label="Stroke color" value="#e6e6e6">' +
          '</div>' +
          '<div class="whiteboard-field">' +
            '<label for="' + MODAL_ID + '-width-std"><i class="ph ph-circle"></i></label>' +
            '<input type="range" id="' + MODAL_ID + '-width-std" aria-label="Stroke width" min="1" max="20" value="3">' +
          '</div>' +
          '<button id="' + MODAL_ID + '-tool-pen-std" class="whiteboard-tool-btn active" title="Pen" aria-label="Pen" aria-pressed="true"><i class="ph ph-pencil-simple"></i></button>' +
          '<button id="' + MODAL_ID + '-tool-select-std" class="whiteboard-tool-btn" title="Select / move / resize" aria-label="Select / move / resize" aria-pressed="false"><i class="ph ph-cursor"></i></button>' +
          '<button id="' + MODAL_ID + '-tool-connector-std" class="whiteboard-tool-btn" title="Connector" aria-label="Connector" aria-pressed="false"><i class="ph ph-arrows-left-right"></i></button>' +
          '<button id="' + MODAL_ID + '-tool-frame-std" class="whiteboard-tool-btn" title="Frame / section" aria-label="Frame / section" aria-pressed="false"><i class="ph ph-frame-corners"></i></button>' +
          '<button id="' + MODAL_ID + '-undo-std" class="whiteboard-tool-btn" title="Undo" aria-label="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
          '<button id="' + MODAL_ID + '-redo-std" class="whiteboard-tool-btn" title="Redo" aria-label="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
          '<button id="' + MODAL_ID + '-clear-std" class="whiteboard-tool-btn" title="Clear" aria-label="Clear"><i class="ph ph-trash"></i></button>' +
          '<button id="' + MODAL_ID + '-save-std" class="whiteboard-tool-btn" title="Save snapshot" aria-label="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
          '<button id="' + MODAL_ID + '-export-png-std" class="whiteboard-tool-btn" title="Export PNG" aria-label="Export PNG"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-export-jpeg-std" class="whiteboard-tool-btn" title="Export JPEG" aria-label="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-export-svg-std" class="whiteboard-tool-btn" title="Export SVG" aria-label="Export SVG"><i class="ph ph-bezier-curve"></i></button>' +
          '<button id="' + MODAL_ID + '-print-std" class="whiteboard-tool-btn" title="Print" aria-label="Print"><i class="ph ph-printer"></i></button>' +
          '<input type="file" id="' + MODAL_ID + '-import-file-std" accept=".plexiboard" style="display:none">' +
          '<button id="' + MODAL_ID + '-import-std" class="whiteboard-tool-btn" title="Import .plexiboard" aria-label="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
          '<button id="' + MODAL_ID + '-templates-btn-std" class="whiteboard-tool-btn" title="Templates" aria-label="Templates" aria-haspopup="menu" aria-expanded="false"><i class="ph ph-shapes"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-out" class="whiteboard-tool-btn" title="Zoom out" aria-label="Zoom out"><i class="ph ph-minus"></i></button>' +
          '<span class="whiteboard-zoom-level" id="' + MODAL_ID + '-zoom-level">100%</span>' +
          '<button id="' + MODAL_ID + '-zoom-in" class="whiteboard-tool-btn" title="Zoom in" aria-label="Zoom in"><i class="ph ph-plus"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-reset" class="whiteboard-tool-btn" title="Reset view" aria-label="Reset view"><i class="ph ph-crosshair"></i></button>' +
          '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
          '<span style="flex:1;"></span>' +
          '<span class="whiteboard-status live" id="' + MODAL_ID + '-status-std">Connected</span>' +
        '</div>' +
        '<div class="whiteboard-toolbar whiteboard-toolbar-arrange" style="padding:6px 12px;background:#16161f;border-bottom:1px solid #2a2a36;display:flex;align-items:center;gap:8px;flex-shrink:0;">' +
          '<button id="' + MODAL_ID + '-group-std" class="whiteboard-tool-btn" title="Group selection" aria-label="Group selection"><i class="ph ph-copy-simple"></i></button>' +
          '<button id="' + MODAL_ID + '-ungroup-std" class="whiteboard-tool-btn" title="Ungroup" aria-label="Ungroup"><i class="ph ph-scissors"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<button id="' + MODAL_ID + '-align-left-std" class="whiteboard-tool-btn" title="Align left" aria-label="Align left"><i class="ph ph-text-align-left"></i></button>' +
          '<button id="' + MODAL_ID + '-align-center-std" class="whiteboard-tool-btn" title="Align center" aria-label="Align center"><i class="ph ph-text-align-center"></i></button>' +
          '<button id="' + MODAL_ID + '-align-right-std" class="whiteboard-tool-btn" title="Align right" aria-label="Align right"><i class="ph ph-text-align-right"></i></button>' +
          '<button id="' + MODAL_ID + '-align-top-std" class="whiteboard-tool-btn" title="Align top" aria-label="Align top"><i class="ph ph-text-align-justify"></i></button>' +
          '<button id="' + MODAL_ID + '-align-middle-std" class="whiteboard-tool-btn" title="Align middle" aria-label="Align middle"><i class="ph ph-rows"></i></button>' +
          '<button id="' + MODAL_ID + '-align-bottom-std" class="whiteboard-tool-btn" title="Align bottom" aria-label="Align bottom"><i class="ph ph-text-align-bottom"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<button id="' + MODAL_ID + '-distribute-h-std" class="whiteboard-tool-btn" title="Distribute horizontally" aria-label="Distribute horizontally"><i class="ph ph-columns"></i></button>' +
          '<button id="' + MODAL_ID + '-distribute-v-std" class="whiteboard-tool-btn" title="Distribute vertically" aria-label="Distribute vertically"><i class="ph ph-rows"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<button id="' + MODAL_ID + '-duplicate-std" class="whiteboard-tool-btn" title="Duplicate (Ctrl+D)" aria-label="Duplicate (Ctrl+D)"><i class="ph ph-copy"></i></button>' +
          '<button id="' + MODAL_ID + '-front-std" class="whiteboard-tool-btn" title="Bring to front" aria-label="Bring to front"><i class="ph ph-arrow-elbow-down-right"></i></button>' +
          '<button id="' + MODAL_ID + '-back-std" class="whiteboard-tool-btn" title="Send to back" aria-label="Send to back"><i class="ph ph-arrow-elbow-up-left"></i></button>' +
          '<span class="whiteboard-toolbar-sep"></span>' +
          '<input type="file" id="' + MODAL_ID + '-image-file-std" accept="image/*" style="display:none">' +
          '<button id="' + MODAL_ID + '-image-std" class="whiteboard-tool-btn" title="Embed image" aria-label="Embed image"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-minimap-btn-std" class="whiteboard-tool-btn active" title="Toggle minimap" aria-label="Toggle minimap" aria-pressed="true"><i class="ph ph-map-trifold"></i></button>' +
          '<span class="whiteboard-hint">Shift+click / drag: multi-select</span>' +
        '</div>' +
        '<div style="flex:1;position:relative;min-height:0;">' +
          '<canvas id="' + MODAL_ID + '-canvas" role="img" aria-label="Whiteboard canvas" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair;"></canvas>' +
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
    state.canvas.addEventListener("pointermove", scheduleStrokeMove);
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
        var onMove = function (me) { scheduleMinimapDrag(me); };
        var onUp = function () {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
      // Keyboard parity for the minimap viewport navigator (see minimap-notes.js).
      wireMinimapKeyboard();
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

    // A throwing send (or a throwing WebSocketManager accessor) must
    // not abort the open (snapshot request + timers below still run):
    // the capability check stays inside the try, and `subscribed`
    // only flips on a landed subscribe so close does not unsubscribe
    // a subscription that never reached the server.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.subscribeArtifact === "function") {
        window.WebSocketManager.subscribeArtifact(state.artifactId);
        state.subscribed = true;
      }
    } catch (error) {
      console.warn("[Whiteboard] subscribeArtifact failed:", error);
    }
    // Same hazard as the subscribe above: keep this capability check
    // inside its own try so a throwing accessor/send cannot abort the
    // open before the timers below start.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.sendArtifactOp === "function") {
        window.WebSocketManager.sendArtifactOp(state.artifactId, "snapshot_request", {});
      }
    } catch (error) {
      console.warn("[Whiteboard] sendArtifactOp failed:", error);
    }
    if (!state.readOnly) {
      startSnapshotTimer();
      startCursorReaper();
      announcePresence();


    }
  }


  return {
    openWhiteboard,
    closeWhiteboard,
    renderStandalone,
  };
}