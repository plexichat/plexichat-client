// Extracted verbatim from whiteboard.js (lines 1003-1297)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

export function createHistoryUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function isValidStrokeColor(...a) { return ctx.isValidStrokeColor(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function applyView(...a) { return ctx.applyView(...a); }
  function renderConnectors(...a) { return ctx.renderConnectors(...a); }
  function renderFrames(...a) { return ctx.renderFrames(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }

  // ---- Undo / Redo ------------------------------------------------------

  function updateUndoButtons() {
    const undoBtn = $(MODAL_ID + "-undo");
    const redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = state.undoStack.length === 0 || state.readOnly;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0 || state.readOnly;
  }

  // The undo stack is heterogeneous: a freehand stroke pushes the stroke
  // itself, while a frame or connector pushes a ``{kind, id}`` marker (see
  // draw.js). undo/redo used to treat every entry as a stroke, so a marker
  // was never matched in ``state.strokes`` -- the frame or connector silently
  // stayed put -- and redo *pushed the marker into* ``state.strokes``, leaving
  // a junk object that ``io.js`` persisted. Each kind is now removed and
  // restored from its own list, and the object is stashed on the entry so
  // redo can put it back.
  function removeEntry(entry) {
    if (entry && entry.kind === "frame") {
      const frames = state.frames || [];
      const idx = frames.findIndex((f) => f.id === entry.id);
      if (idx !== -1) {
        entry.removed = frames[idx];
        frames.splice(idx, 1);
      }
      return;
    }
    if (entry && entry.kind === "connector") {
      const connectors = state.connectors || [];
      const idx = connectors.findIndex((c) => c.id === entry.id);
      if (idx !== -1) {
        entry.removed = connectors[idx];
        connectors.splice(idx, 1);
      }
      return;
    }
    // Keep the persisted stroke list in sync so an undone stroke does not
    // resurrect after reload: the snapshot serializes ``state.strokes``, which
    // must always reflect exactly what is visible.
    const idx = state.strokes.indexOf(entry);
    if (idx !== -1) state.strokes.splice(idx, 1);
  }

  function restoreEntry(entry) {
    if (entry && entry.kind === "frame") {
      if (entry.removed) (state.frames || []).push(entry.removed);
      return;
    }
    if (entry && entry.kind === "connector") {
      if (entry.removed) (state.connectors || []).push(entry.removed);
      return;
    }
    state.strokes.push(entry);
  }

  function undo() {
    if (state.readOnly || state.undoStack.length === 0) return;
    const entry = state.undoStack.pop();
    state.redoStack.push(entry);
    removeEntry(entry);
    state.dirty = true;
    replayStrokes();
    updateUndoButtons();
    void persistSnapshot();
  }

  function redo() {
    if (state.readOnly || state.redoStack.length === 0) return;
    const entry = state.redoStack.pop();
    state.undoStack.push(entry);
    restoreEntry(entry);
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


  return {
    updateUndoButtons,
    undo,
    redo,
    replayStrokes,
  };
}
