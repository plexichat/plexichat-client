// Extracted verbatim from whiteboard.js (lines 2958-3334)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

import { isEditableTarget } from "../app/shortcut-guard.js";

export function createLifecycle(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function beginStroke(...a) { return ctx.beginStroke(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const PHOSPHOR_ICON = ctx.PHOSPHOR_ICON;
  const state = ctx.state;
  const TOOLS = ctx.TOOLS;
  function $(...a) { return ctx.$(...a); }
  function escapeHtmlText(...a) { return ctx.escapeHtmlText(...a); }
  function exportWhiteboardPNG(...a) { return ctx.exportWhiteboardPNG(...a); }
  function exportWhiteboardJPEG(...a) { return ctx.exportWhiteboardJPEG(...a); }
  function exportWhiteboardPDF(...a) { return ctx.exportWhiteboardPDF(...a); }
  function exportWhiteboardSVG(...a) { return ctx.exportWhiteboardSVG(...a); }
  function loadPlexiboardFile(...a) { return ctx.loadPlexiboardFile(...a); }
  function pointerPos(...a) { return ctx.pointerPos(...a); }
  function zoomAt(...a) { return ctx.zoomAt(...a); }
  function resetView(...a) { return ctx.resetView(...a); }
  function onWheel(...a) { return ctx.onWheel(...a); }
  function extendStroke(...a) { return ctx.extendStroke(...a); }
  function scheduleStrokeMove(...a) { return ctx.scheduleStrokeMove(...a); }
  function endStroke(...a) { return ctx.endStroke(...a); }
  function updateUndoButtons(...a) { return ctx.updateUndoButtons(...a); }
  function undo(...a) { return ctx.undo(...a); }
  function redo(...a) { return ctx.redo(...a); }
  function hitTest(...a) { return ctx.hitTest(...a); }
  function selectObject(...a) { return ctx.selectObject(...a); }
  function clearSelection(...a) { return ctx.clearSelection(...a); }
  function sendCursor(...a) { return ctx.sendCursor(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function toggleTemplates(...a) { return ctx.toggleTemplates(...a); }
  function selectTool(...a) { return ctx.selectTool(...a); }
  function beginTextEdit(...a) { return ctx.beginTextEdit(...a); }
  function deleteSelection(...a) { return ctx.deleteSelection(...a); }
  function groupSelection(...a) { return ctx.groupSelection(...a); }
  function ungroupSelection(...a) { return ctx.ungroupSelection(...a); }
  function alignSelection(...a) { return ctx.alignSelection(...a); }
  function distributeSelection(...a) { return ctx.distributeSelection(...a); }
  function bringToFront(...a) { return ctx.bringToFront(...a); }
  function sendToBack(...a) { return ctx.sendToBack(...a); }
  function duplicateSelection(...a) { return ctx.duplicateSelection(...a); }
  function insertImageFromFile(...a) { return ctx.insertImageFromFile(...a); }
  function minimapPointer(...a) { return ctx.minimapPointer(...a); }
  function scheduleMinimapDrag(...a) { return ctx.scheduleMinimapDrag(...a); }
  function toggleMinimap(...a) { return ctx.toggleMinimap(...a); }
  function wireMinimapKeyboard(...a) { return ctx.wireMinimapKeyboard(...a); }
  function openNotePopup(...a) { return ctx.openNotePopup(...a); }
  function closeWhiteboard(...a) { return ctx.closeWhiteboard(...a); }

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
           '<input type="color" id="' + MODAL_ID + '-color" aria-label="Stroke color" value="#e6e6e6">' +
         '</div>' +
         '<div class="whiteboard-field">' +
           '<label for="' + MODAL_ID + '-width"><i class="ph ph-circle"></i></label>' +
           '<input type="range" id="' + MODAL_ID + '-width" min="1" max="20" value="3">' +
         '</div>' +
         '<button id="' + MODAL_ID + '-tool-pen" class="whiteboard-tool-btn active" title="Pen" aria-label="Pen" aria-pressed="true"><i class="ph ph-pencil-simple"></i></button>' +
         '<button id="' + MODAL_ID + '-tool-select" class="whiteboard-tool-btn" title="Select / move / resize" aria-label="Select / move / resize" aria-pressed="false"><i class="ph ph-cursor"></i></button>' +
         '<button id="' + MODAL_ID + '-tool-connector" class="whiteboard-tool-btn" title="Connector" aria-label="Connector" aria-pressed="false"><i class="ph ph-arrows-left-right"></i></button>' +
         '<button id="' + MODAL_ID + '-tool-frame" class="whiteboard-tool-btn" title="Frame / section" aria-label="Frame / section" aria-pressed="false"><i class="ph ph-frame-corners"></i></button>' +
         '<button id="' + MODAL_ID + '-undo" class="whiteboard-tool-btn" title="Undo" aria-label="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
         '<button id="' + MODAL_ID + '-redo" class="whiteboard-tool-btn" title="Redo" aria-label="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
         '<button id="' + MODAL_ID + '-clear" class="whiteboard-tool-btn" title="Clear" aria-label="Clear"><i class="ph ph-trash"></i></button>' +
          '<button id="' + MODAL_ID + '-save" class="whiteboard-tool-btn" title="Save snapshot" aria-label="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
          '<button id="' + MODAL_ID + '-export-png" class="whiteboard-tool-btn" title="Export PNG" aria-label="Export PNG"><i class="ph ph-image"></i></button>' +
          '<button id="' + MODAL_ID + '-export-jpeg" class="whiteboard-tool-btn" title="Export JPEG" aria-label="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-export-svg" class="whiteboard-tool-btn" title="Export SVG" aria-label="Export SVG"><i class="ph ph-bezier-curve"></i></button>' +
          '<button id="' + MODAL_ID + '-print" class="whiteboard-tool-btn" title="Print" aria-label="Print"><i class="ph ph-printer"></i></button>' +
          '<input type="file" id="' + MODAL_ID + '-import-file" accept=".plexiboard" style="display:none">' +
          '<button id="' + MODAL_ID + '-import" class="whiteboard-tool-btn" title="Import .plexiboard" aria-label="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
          '<button id="' + MODAL_ID + '-templates-btn" class="whiteboard-tool-btn" title="Templates" aria-label="Templates" aria-haspopup="menu" aria-expanded="false"><i class="ph ph-shapes"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-out" class="whiteboard-tool-btn" title="Zoom out" aria-label="Zoom out"><i class="ph ph-minus"></i></button>' +
          '<span class="whiteboard-zoom-level" id="' + MODAL_ID + '-zoom-level">100%</span>' +
          '<button id="' + MODAL_ID + '-zoom-in" class="whiteboard-tool-btn" title="Zoom in" aria-label="Zoom in"><i class="ph ph-plus"></i></button>' +
          '<button id="' + MODAL_ID + '-zoom-reset" class="whiteboard-tool-btn" title="Reset view" aria-label="Reset view"><i class="ph ph-crosshair"></i></button>' +
          '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
          '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
         '<span class="whiteboard-readonly-badge hidden" id="' + MODAL_ID + '-readonly"><i class="ph ph-lock"></i> Read-only</span>' +
       '</div>' +
       '<div class="whiteboard-toolbar whiteboard-toolbar-arrange">' +
         '<button id="' + MODAL_ID + '-group" class="whiteboard-tool-btn" title="Group selection" aria-label="Group selection"><i class="ph ph-copy-simple"></i></button>' +
         '<button id="' + MODAL_ID + '-ungroup" class="whiteboard-tool-btn" title="Ungroup" aria-label="Ungroup"><i class="ph ph-scissors"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<button id="' + MODAL_ID + '-align-left" class="whiteboard-tool-btn" title="Align left" aria-label="Align left"><i class="ph ph-text-align-left"></i></button>' +
         '<button id="' + MODAL_ID + '-align-center" class="whiteboard-tool-btn" title="Align center" aria-label="Align center"><i class="ph ph-text-align-center"></i></button>' +
         '<button id="' + MODAL_ID + '-align-right" class="whiteboard-tool-btn" title="Align right" aria-label="Align right"><i class="ph ph-text-align-right"></i></button>' +
         '<button id="' + MODAL_ID + '-align-top" class="whiteboard-tool-btn" title="Align top" aria-label="Align top"><i class="ph ph-text-align-justify"></i></button>' +
         '<button id="' + MODAL_ID + '-align-middle" class="whiteboard-tool-btn" title="Align middle" aria-label="Align middle"><i class="ph ph-rows"></i></button>' +
         '<button id="' + MODAL_ID + '-align-bottom" class="whiteboard-tool-btn" title="Align bottom" aria-label="Align bottom"><i class="ph ph-text-align-bottom"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<button id="' + MODAL_ID + '-distribute-h" class="whiteboard-tool-btn" title="Distribute horizontally" aria-label="Distribute horizontally"><i class="ph ph-columns"></i></button>' +
         '<button id="' + MODAL_ID + '-distribute-v" class="whiteboard-tool-btn" title="Distribute vertically" aria-label="Distribute vertically"><i class="ph ph-rows"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<button id="' + MODAL_ID + '-duplicate" class="whiteboard-tool-btn" title="Duplicate (Ctrl+D)" aria-label="Duplicate (Ctrl+D)"><i class="ph ph-copy"></i></button>' +
         '<button id="' + MODAL_ID + '-front" class="whiteboard-tool-btn" title="Bring to front" aria-label="Bring to front"><i class="ph ph-arrow-elbow-down-right"></i></button>' +
         '<button id="' + MODAL_ID + '-back" class="whiteboard-tool-btn" title="Send to back" aria-label="Send to back"><i class="ph ph-arrow-elbow-up-left"></i></button>' +
         '<span class="whiteboard-toolbar-sep"></span>' +
         '<input type="file" id="' + MODAL_ID + '-image-file" accept="image/*" style="display:none">' +
         '<button id="' + MODAL_ID + '-image" class="whiteboard-tool-btn" title="Embed image" aria-label="Embed image"><i class="ph ph-image"></i></button>' +
         '<button id="' + MODAL_ID + '-minimap-btn" class="whiteboard-tool-btn active" title="Toggle minimap" aria-label="Toggle minimap" aria-pressed="true"><i class="ph ph-map-trifold"></i></button>' +
         '<span class="whiteboard-hint">Shift+click / drag: multi-select</span>' +
       '</div>' +
       '<div class="whiteboard-stage">' +
         '<canvas id="' + MODAL_ID + '-canvas" class="whiteboard-canvas" role="img" aria-label="Whiteboard canvas"></canvas>' +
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
     modal.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:var(--z-modal,1000);display:flex;flex-direction:column;background:#16161f;border:1px solid #2a2a36;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.5);width:min(92vw,1100px);height:min(88vh,760px);overflow:hidden;";
     modal.innerHTML =
       '<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid #2a2a36;cursor:grab;user-select:none;" id="' + MODAL_ID + '-header">' +
         '<span style="font-weight:600;color:#e6e6f0;user-select:text;">' + escapeHtmlText(state.artifact && state.artifact.title ? state.artifact.title : "Whiteboard") + '</span>' +
         '<button id="' + MODAL_ID + '-close" aria-label="Close whiteboard" title="Close whiteboard" style="background:none;border:none;color:#b6b6c2;cursor:pointer;font-size:18px;padding:0 4px;">&times;</button>' +
       '</div>' +
       '<div style="flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden;" id="' + MODAL_ID + '-body">' +
         '<div class="whiteboard-toolbar" style="padding:8px 12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #2a2a36;flex-shrink:0;">' +
           '<div class="whiteboard-field"><label for="' + MODAL_ID + '-color"><i class="ph ph-palette"></i></label><input type="color" id="' + MODAL_ID + '-color" aria-label="Stroke color" value="#e6e6e6"></div>' +
           '<div class="whiteboard-field"><label for="' + MODAL_ID + '-width"><i class="ph ph-circle"></i></label><input type="range" id="' + MODAL_ID + '-width" min="1" max="20" value="3"></div>' +
           '<button id="' + MODAL_ID + '-undo" class="whiteboard-tool-btn" title="Undo" aria-label="Undo"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
           '<button id="' + MODAL_ID + '-redo" class="whiteboard-tool-btn" title="Redo" aria-label="Redo"><i class="ph ph-arrow-clockwise"></i></button>' +
           '<button id="' + MODAL_ID + '-clear" class="whiteboard-tool-btn" title="Clear" aria-label="Clear"><i class="ph ph-trash"></i></button>' +
            '<button id="' + MODAL_ID + '-save" class="whiteboard-tool-btn" title="Save snapshot" aria-label="Save snapshot"><i class="ph ph-floppy-disk"></i></button>' +
            '<button id="' + MODAL_ID + '-export-png" class="whiteboard-tool-btn" title="Export PNG" aria-label="Export PNG"><i class="ph ph-image"></i></button>' +
            '<button id="' + MODAL_ID + '-export-jpeg" class="whiteboard-tool-btn" title="Export JPEG" aria-label="Export JPEG"><i class="ph ph-file-jpg"></i></button>' +
          '<button id="' + MODAL_ID + '-export-svg" class="whiteboard-tool-btn" title="Export SVG" aria-label="Export SVG"><i class="ph ph-bezier-curve"></i></button>' +
            '<button id="' + MODAL_ID + '-print" class="whiteboard-tool-btn" title="Print" aria-label="Print"><i class="ph ph-printer"></i></button>' +
            '<input type="file" id="' + MODAL_ID + '-import-file" accept=".plexiboard" style="display:none">' +
            '<button id="' + MODAL_ID + '-import" class="whiteboard-tool-btn" title="Import .plexiboard" aria-label="Import .plexiboard"><i class="ph ph-folder-open"></i></button>' +
            '<button id="' + MODAL_ID + '-templates-btn" class="whiteboard-tool-btn" title="Templates" aria-label="Templates" aria-haspopup="menu" aria-expanded="false"><i class="ph ph-shapes"></i></button>' +
            '<button id="' + MODAL_ID + '-zoom-out" class="whiteboard-tool-btn" title="Zoom out" aria-label="Zoom out"><i class="ph ph-minus"></i></button>' +
            '<span class="whiteboard-zoom-level" id="' + MODAL_ID + '-zoom-level">100%</span>' +
            '<button id="' + MODAL_ID + '-zoom-in" class="whiteboard-tool-btn" title="Zoom in" aria-label="Zoom in"><i class="ph ph-plus"></i></button>' +
            '<button id="' + MODAL_ID + '-zoom-reset" class="whiteboard-tool-btn" title="Reset view" aria-label="Reset view"><i class="ph ph-crosshair"></i></button>' +
            '<span class="whiteboard-status" id="' + MODAL_ID + '-status">Connected</span>' +
            '<span class="whiteboard-participants" id="' + MODAL_ID + '-participants"></span>' +
           '<span class="whiteboard-readonly-badge hidden" id="' + MODAL_ID + '-readonly"><i class="ph ph-lock"></i> Read-only</span>' +
         '</div>' +
         '<div class="whiteboard-stage" style="flex:1;position:relative;min-height:0;">' +
           '<canvas id="' + MODAL_ID + '-canvas" class="whiteboard-canvas" role="img" aria-label="Whiteboard canvas" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair;"></canvas>' +
           '<canvas id="' + MODAL_ID + '-overlay" class="whiteboard-overlay" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;"></canvas>' +
         '</div>' +
       '</div>';
      document.body.appendChild(modal);
      var header = $(MODAL_ID + '-header');
      if (header) {
       // Coalesce the drag burst into one animation frame. mousemove fires far
       // more often than paint and each run writes inline styles, so keep the
       // latest pointer position and apply it once per frame (last event wins).
       var scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
         ? globalThis.requestAnimationFrame.bind(globalThis)
         : (cb) => setTimeout(cb, 0);
       var cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
         ? globalThis.cancelAnimationFrame.bind(globalThis)
         : clearTimeout;
       header.addEventListener("mousedown", function (e) {
         if (e.button !== 0) return;
         var startX = e.clientX;
         var startY = e.clientY;
         var origLeft = modal.offsetLeft;
         var origTop = modal.offsetTop;
         var dragFrame = 0;
         var dragClientX = 0;
         var dragClientY = 0;
         function applyDrag() {
           var dx = dragClientX - startX;
           var dy = dragClientY - startY;
           modal.style.left = (origLeft + dx) + "px";
           modal.style.top = (origTop + dy) + "px";
           modal.style.transform = "none";
         }
         function onMove(me) {
           dragClientX = me.clientX;
           dragClientY = me.clientY;
           if (dragFrame) return;
           dragFrame = scheduleFrame(function () {
             dragFrame = 0;
             applyDrag();
           });
         }
         function onUp() {
           if (dragFrame) { try { cancelFrame(dragFrame); } catch (err) {} dragFrame = 0; }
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
      canvas.addEventListener("pointermove", scheduleStrokeMove);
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
        var onMove = function (me) { scheduleMinimapDrag(me); };
        var onUp = function () {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
      // The minimap canvas is also a keyboard-operable viewport navigator:
      // tab to it and use arrows / Home to pan (see minimap-notes.js).
      wireMinimapKeyboard();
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
    // Toolbar fields (stroke colour / width) and the board-comment popup are
    // text-entry controls: they own Backspace, Ctrl+Z, Space and friends. This
    // document-level handler used to run through them, so Backspace in a
    // comment deleted the selected canvas object, Ctrl+Z undid the drawing
    // instead of the text, and Space armed pan mode mid-typing. Defer to the
    // same shared guard the shell's global shortcuts use.
    if (isEditableTarget(e.target)) return;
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


  return {
    wireControls,
    onKeyup,
    onCanvasDblClick,
    onKeydown,
    ensureModal,
  };
}
