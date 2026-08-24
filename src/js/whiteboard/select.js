// Extracted verbatim from whiteboard.js (lines 1298-1634)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { unionBounds } from "../whiteboard/arrange.js";

export function createSelectUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const state = ctx.state;
  function applyView(...a) { return ctx.applyView(...a); }
  function pointerPos(...a) { return ctx.pointerPos(...a); }
  function connectorEndpoint(...a) { return ctx.connectorEndpoint(...a); }
  function moveAttachedConnectors(...a) { return ctx.moveAttachedConnectors(...a); }
  function moveFrameChildren(...a) { return ctx.moveFrameChildren(...a); }
  function renderCursors(...a) { return ctx.renderCursors(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastMutation(...a) { return ctx.broadcastMutation(...a); }
  function updateToolButtons(...a) { return ctx.updateToolButtons(...a); }
  function groupMembersOf(...a) { return ctx.groupMembersOf(...a); }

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


  return {
    shapeBounds,
    textBounds,
    pointInBounds,
    hitTest,
    selectionBounds,
    renderSelection,
    selectObject,
    clearSelection,
    resizeHandleAt,
    beginDrag,
    applyDrag,
    moveGroupMembers,
    endDrag,
    applyShapeResize,
    applyFrameResize,
  };
}
