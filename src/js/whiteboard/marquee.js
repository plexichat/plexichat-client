// Extracted verbatim from whiteboard.js (lines 2376-2535)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

export function createMarqueeUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const state = ctx.state;
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function applyView(...a) { return ctx.applyView(...a); }
  function shapeBounds(...a) { return ctx.shapeBounds(...a); }
  function textBounds(...a) { return ctx.textBounds(...a); }
  function renderSelection(...a) { return ctx.renderSelection(...a); }
  function connectorEndpoint(...a) { return ctx.connectorEndpoint(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastOp(...a) { return ctx.broadcastOp(...a); }
  function nextTemplateId(...a) { return ctx.nextTemplateId(...a); }

  // ---- Multi-select / marquee -------------------------------------------

  // All selectable objects with a bounding box, in render order.
  function allSelectables() {
    var out = [];
    (state.frames || []).forEach(function (f) {
      out.push({ kind: "frame", id: f.id, bounds: { x: f.x, y: f.y, w: f.w, h: f.h } });
    });
    (state.shapes || []).forEach(function (s) {
      out.push({ kind: "shape", id: s.id, bounds: shapeBounds(s) });
    });
    (state.images || []).forEach(function (im) {
      out.push({ kind: "image", id: im.id, bounds: { x: im.x, y: im.y, w: im.w, h: im.h } });
    });
    (state.textElements || []).forEach(function (t) {
      out.push({ kind: "text", id: t.id, bounds: textBounds(t) });
    });
    (state.connectors || []).forEach(function (c) {
      var a = connectorEndpoint(c.from);
      var b = connectorEndpoint(c.to);
      if (a && b) {
        out.push({
          kind: "connector",
          id: c.id,
          bounds: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) },
        });
      }
    });
    return out;
  }

  function objectByKind(kind, id) {
    if (kind === "shape") return state.shapes.find(function (s) { return s.id === id; }) || null;
    if (kind === "text") return state.textElements.find(function (t) { return t.id === id; }) || null;
    if (kind === "connector") return state.connectors.find(function (c) { return c.id === id; }) || null;
    if (kind === "frame") return state.frames.find(function (f) { return f.id === id; }) || null;
    if (kind === "image") return state.images.find(function (im) { return im.id === id; }) || null;
    return null;
  }

  function inMultiSelection(kind, id) {
    return state.multiSelection.some(function (s) { return s.kind === kind && s.id === id; });
  }

  function toggleMultiSelect(hit) {
    if (inMultiSelection(hit.kind, hit.id)) {
      state.multiSelection = state.multiSelection.filter(function (s) { return !(s.kind === hit.kind && s.id === hit.id); });
      if (state.selection && state.selection.kind === hit.kind && state.selection.id === hit.id) {
        state.selection = null;
      }
    } else {
      state.multiSelection.push({ kind: hit.kind, id: hit.id });
      state.selection = { kind: hit.kind, id: hit.id };
    }
    renderSelection();
  }

  function selectionObjects() {
    // When a single object is selected (no multi-select), operate on it alone.
    if (state.multiSelection.length === 0) {
      if (!state.selection) return [];
      var single = objectByKind(state.selection.kind, state.selection.id);
      return single ? [{ kind: state.selection.kind, id: state.selection.id, obj: single }] : [];
    }
    return state.multiSelection
      .map(function (s) { return { kind: s.kind, id: s.id, obj: objectByKind(s.kind, s.id) }; })
      .filter(function (s) { return !!s.obj; });
  }

  function drawMarquee() {
    if (!state.overlayCtx || !state.marquee) return;
    var octx = state.overlayCtx;
    octx.clearRect(0, 0, state.overlay.width, state.overlay.height);
    applyView(octx);
    var a = state.marquee.start;
    var b = state.marquee.current;
    octx.strokeStyle = "#36c5ff";
    octx.lineWidth = 1 / (state.view.zoom || 1);
    octx.setLineDash([5 / (state.view.zoom || 1), 4 / (state.view.zoom || 1)]);
    octx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    octx.setLineDash([]);
    octx.fillStyle = "rgba(54,197,255,0.08)";
    octx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  }

  function finishMarquee() {
    if (!state.marquee) return;
    var a = state.marquee.start;
    var b = state.marquee.current;
    state.marquee = null;
    var minX = Math.min(a.x, b.x);
    var minY = Math.min(a.y, b.y);
    var maxX = Math.max(a.x, b.x);
    var maxY = Math.max(a.y, b.y);
    var hits = allSelectables().filter(function (s) {
      var sb = s.bounds;
      return sb.x <= maxX && sb.x + sb.w >= minX && sb.y <= maxY && sb.y + sb.h >= minY;
    });
    state.multiSelection = hits.map(function (s) { return { kind: s.kind, id: s.id }; });
    if (state.multiSelection.length === 1) {
      state.selection = state.multiSelection[0];
    } else if (state.multiSelection.length > 1) {
      state.selection = null;
    }
    renderSelection();
  }

  // ---- Grouping ---------------------------------------------------------

  // Resolve the full set of ids that move together with a given id (its group
  // membership, recursively).
  function groupMembersOf(id) {
    var out = [id];
    var changed = true;
    while (changed) {
      changed = false;
      state.groups.forEach(function (g) {
        var intersects = out.some(function (oid) { return g.childIds.indexOf(oid) !== -1; });
        if (intersects) {
          g.childIds.forEach(function (cid) {
            if (out.indexOf(cid) === -1) { out.push(cid); changed = true; }
          });
        }
      });
    }
    return out;
  }

  function groupSelection() {
    var sel = selectionObjects();
    if (sel.length < 2) {
      if (typeof window.showToast === "function") {
        window.showToast("Select at least two objects to group.", "info");
      }
      return;
    }
    var ids = sel.map(function (s) { return s.id; });
    state.groups.push({ id: nextTemplateId("grp"), childIds: ids });
    state.multiSelection = [];
    state.selection = { kind: "group", id: state.groups[state.groups.length - 1].id };
    state.dirty = true;
    renderSelection();
    void persistSnapshot();
    broadcastOp("groups", { groups: state.groups, actor_id: currentUserId() });
  }

  function ungroupSelection() {
    var sel = selectionObjects();
    var ids = sel.map(function (s) { return s.id; });
    state.groups = state.groups.filter(function (g) {
      return !g.childIds.some(function (cid) { return ids.indexOf(cid) !== -1; });
    });
    state.selection = null;
    state.multiSelection = [];
    state.dirty = true;
    renderSelection();
    void persistSnapshot();
    broadcastOp("groups", { groups: state.groups, actor_id: currentUserId() });
  }


  return {
    allSelectables,
    objectByKind,
    inMultiSelection,
    toggleMultiSelect,
    selectionObjects,
    drawMarquee,
    finishMarquee,
    groupMembersOf,
    groupSelection,
    ungroupSelection,
  };
}
