// Extracted verbatim from whiteboard.js (lines 2536-2635)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { alignObjects, distributeObjects, reorderItems } from "../whiteboard/arrange.js";

export function createArrangeUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const state = ctx.state;
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function renderSelection(...a) { return ctx.renderSelection(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastOp(...a) { return ctx.broadcastOp(...a); }
  function broadcastMutation(...a) { return ctx.broadcastMutation(...a); }
  function nextTemplateId(...a) { return ctx.nextTemplateId(...a); }
  function selectionObjects(...a) { return ctx.selectionObjects(...a); }

  // ---- Alignment / distribution / z-order / duplicate --------------------

  function alignSelection(mode) {
    var sel = selectionObjects();
    if (sel.length < 2) return;
    alignObjects(sel.map(function (s) { return s.obj; }), mode);
    afterArrange(sel);
  }

  function distributeSelection(mode) {
    var sel = selectionObjects();
    if (sel.length < 3) {
      if (typeof window.showToast === "function") {
        window.showToast("Select at least three objects to distribute.", "info");
      }
      return;
    }
    distributeObjects(sel.map(function (s) { return s.obj; }), mode);
    afterArrange(sel);
  }

  function afterArrange(sel) {
    state.dirty = true;
    replayStrokes();
    renderSelection();
    void persistSnapshot();
    sel.forEach(function (s) { broadcastMutation(s.kind, s.id); });
  }

  function bringToFront() {
    var sel = selectionObjects();
    var ids = sel.map(function (s) { return s.id; });
    state.shapes = reorderItems(state.shapes, ids, "front");
    state.textElements = reorderItems(state.textElements, ids, "front");
    state.images = reorderItems(state.images, ids, "front");
    state.connectors = reorderItems(state.connectors, ids, "front");
    afterArrange(sel);
  }

  function sendToBack() {
    var sel = selectionObjects();
    var ids = sel.map(function (s) { return s.id; });
    state.shapes = reorderItems(state.shapes, ids, "back");
    state.textElements = reorderItems(state.textElements, ids, "back");
    state.images = reorderItems(state.images, ids, "back");
    state.connectors = reorderItems(state.connectors, ids, "back");
    afterArrange(sel);
  }

  function duplicateSelection() {
    var sel = selectionObjects();
    if (sel.length === 0) return;
    var offset = 24;
    sel.forEach(function (s) {
      var copy = JSON.parse(JSON.stringify(s.obj));
      copy.id = nextTemplateId(prefixForKind(s.kind));
      copy.x = Number(copy.x || 0) + offset;
      copy.y = Number(copy.y || 0) + offset;
      if (s.kind === "shape") state.shapes.push(copy);
      else if (s.kind === "text") state.textElements.push(copy);
      else if (s.kind === "image") state.images.push(copy);
      else if (s.kind === "connector") state.connectors.push(copy);
      else if (s.kind === "frame") {
        copy.childIds = [];
        state.frames.push(copy);
      }
      if (s.kind === "shape") {
        // Duplicate attached connectors with the copy.
        state.connectors.forEach(function (c) {
          if (c.from && c.from.shapeId === s.id) {
            var cc = JSON.parse(JSON.stringify(c));
            cc.id = nextTemplateId("cn");
            cc.from = Object.assign({}, cc.from, { shapeId: copy.id });
            state.connectors.push(cc);
          }
        });
      }
    });
    state.multiSelection = [];
    state.selection = null;
    state.dirty = true;
    replayStrokes();
    renderSelection();
    void persistSnapshot();
    broadcastOp("template", {
      shapes: state.shapes,
      text_elements: state.textElements,
      actor_id: currentUserId(),
    });
  }

  function prefixForKind(kind) {
    if (kind === "shape") return "sh";
    if (kind === "text") return "tx";
    if (kind === "image") return "im";
    if (kind === "connector") return "cn";
    if (kind === "frame") return "fr";
    return "el";
  }


  return {
    alignSelection,
    distributeSelection,
    afterArrange,
    bringToFront,
    sendToBack,
    duplicateSelection,
    prefixForKind,
  };
}
