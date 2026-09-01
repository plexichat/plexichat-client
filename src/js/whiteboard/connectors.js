// Extracted verbatim from whiteboard.js (lines 1635-1782)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

export function createConnectorsUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function isValidStrokeColor(...a) { return ctx.isValidStrokeColor(...a); }
  const state = ctx.state;
  function shapeBounds(...a) { return ctx.shapeBounds(...a); }
  function textBounds(...a) { return ctx.textBounds(...a); }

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

  function autoAnchor(shape, other, _fallback) {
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

  function moveAttachedConnectors(_shapeId) {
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

  return {
    shapeById,
    connectorEndpoint,
    connectorEndpoints,
    autoAnchor,
    renderConnectors,
    moveAttachedConnectors,
    renderFrames,
    moveFrameChildren,
    shapeCenterInFrame,
    assignFrameChildren,
  };
}
