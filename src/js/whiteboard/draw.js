// Extracted verbatim from whiteboard.js (lines 565-1002)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

import { createStageResizeCoalescer } from "./stage-resize-coalescer.js";

export function createDraw(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function serializeCanvas(...a) { return ctx.serializeCanvas(...a); }
  function applySnapshotDataUrl(...a) { return ctx.applySnapshotDataUrl(...a); }
  function updateUndoButtons(...a) { return ctx.updateUndoButtons(...a); }
  function hitTest(...a) { return ctx.hitTest(...a); }
  function selectObject(...a) { return ctx.selectObject(...a); }
  function clearSelection(...a) { return ctx.clearSelection(...a); }
  function beginDrag(...a) { return ctx.beginDrag(...a); }
  function applyDrag(...a) { return ctx.applyDrag(...a); }
  function endDrag(...a) { return ctx.endDrag(...a); }
  function connectorEndpoint(...a) { return ctx.connectorEndpoint(...a); }
  function assignFrameChildren(...a) { return ctx.assignFrameChildren(...a); }
  function sendCursor(...a) { return ctx.sendCursor(...a); }
  function renderCursors(...a) { return ctx.renderCursors(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastOp(...a) { return ctx.broadcastOp(...a); }
  function nextTemplateId(...a) { return ctx.nextTemplateId(...a); }
  function toggleMultiSelect(...a) { return ctx.toggleMultiSelect(...a); }
  function drawMarquee(...a) { return ctx.drawMarquee(...a); }
  function finishMarquee(...a) { return ctx.finishMarquee(...a); }
  function scheduleMinimap(...a) { return ctx.scheduleMinimap(...a); }
  function addNoteAt(...a) { return ctx.addNoteAt(...a); }
  function openNotePopup(...a) { return ctx.openNotePopup(...a); }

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
    // A stage resize can deliver several observer notifications in a row.
    // Reading layout (getBoundingClientRect on the stage and again inside
    // resizeCanvasToDisplay) and rewriting the canvas backing store in each
    // one thrashes the frame, so keep only one apply per animation frame.
    var scheduleStageResize = createStageResizeCoalescer(function () {
      // Guard: skip while the panel is display:none / not laid out (a
      // getBoundingClientRect of 0 would clobber the backing store).
      const box = target.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return;
      resizeCanvasToDisplay();
    });
    state.stageResizeObserver = new ResizeObserver(function () { scheduleStageResize(); });
    state._cancelStageResize = scheduleStageResize.cancel;
    state.stageResizeObserver.observe(target);
    state.stageResizeObserverTarget = target;
  }

  function stopStageResizeObserver() {
    if (state.stageResizeObserver) {
      state.stageResizeObserver.disconnect();
      state.stageResizeObserver = null;
      state.stageResizeObserverTarget = null;
    }
    if (state._cancelStageResize) {
      state._cancelStageResize();
      state._cancelStageResize = null;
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

  // A drawing drag fires pointermove far more often than the browser paints.
  // Each extendStroke reads layout (getBoundingClientRect via pointerPos) and
  // writes the canvas (drawSegment / replayStrokes), so coalesce a burst of
  // moves into one animation frame and keep only the newest pointer position.
  var strokeMoveFrame = 0;
  var pendingStrokeEvent = null;
  var scheduleStrokeFrame = (typeof globalThis.requestAnimationFrame === 'function')
    ? globalThis.requestAnimationFrame.bind(globalThis)
    : (cb) => setTimeout(cb, 0);
  var cancelStrokeFrameRAF = (typeof globalThis.cancelAnimationFrame === 'function')
    ? globalThis.cancelAnimationFrame.bind(globalThis)
    : clearTimeout;
  function applyStrokeMove() {
    strokeMoveFrame = 0;
    var e = pendingStrokeEvent;
    pendingStrokeEvent = null;
    if (e) extendStroke(e);
  }
  function scheduleStrokeMove(e) {
    pendingStrokeEvent = e;
    if (strokeMoveFrame) return;
    strokeMoveFrame = scheduleStrokeFrame(applyStrokeMove);
  }
  function cancelStrokeMove() {
    if (strokeMoveFrame) { try { cancelStrokeFrameRAF(strokeMoveFrame); } catch (err) {} }
    strokeMoveFrame = 0;
    pendingStrokeEvent = null;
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
    // pointerup / pointerleave carries the final position itself; drop any
    // coalesced intermediate move so it cannot extend the stroke after close.
    cancelStrokeMove();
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


  return {
    applyView,
    screenToWorld,
    resizeCanvasToDisplay,
    ensureStageResizeObserver,
    stopStageResizeObserver,
    pointerPos,
    redraw,
    updateZoomLabel,
    zoomAt,
    panBy,
    resetView,
    onWheel,
    extendStroke,
    scheduleStrokeMove,
    cancelStrokeMove,
    endStroke,
    drawFrameDraft,
    drawConnectorDraft,
    finishFrameDraft,
    finishConnectorDraft,
    isValidStrokeColor,
    beginStroke,
    drawRemoteStroke,
  };
}
