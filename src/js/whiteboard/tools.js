// Extracted verbatim from whiteboard.js (lines 2270-2375)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { setToolPressed } from "./tool-aria.js";

export function createToolsUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function textBounds(...a) { return ctx.textBounds(...a); }
  function clearSelection(...a) { return ctx.clearSelection(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastOp(...a) { return ctx.broadcastOp(...a); }
  function broadcastMutation(...a) { return ctx.broadcastMutation(...a); }

  // ---- Tool selection ----------------------------------------------------

  const TOOLS = [
    { id: "pen", label: "Pen", icon: "ph-pencil-simple" },
    { id: "select", label: "Select", icon: "ph-cursor" },
    { id: "connector", label: "Connector", icon: "ph-arrows-left-right" },
    { id: "frame", label: "Frame / Section", icon: "ph-frame-corners" },
    { id: "note", label: "Comment", icon: "ph-chat-circle" },
  ];

  function selectTool(toolId) {
    if (TOOLS.some(function (t) { return t.id === toolId; })) {
      state.tool = toolId;
    }
    if (toolId !== "select") clearSelection();
    updateToolButtons();
    if (state.canvas) {
      state.canvas.style.cursor = toolId === "pen" ? "crosshair" : "default";
    }
    if (toolId === "note" && typeof window.showToast === "function") {
      window.showToast("Click anywhere to leave a comment.", "info");
    }
  }

  function updateToolButtons() {
    TOOLS.forEach(function (tool) {
      var btn = $(MODAL_ID + "-tool-" + tool.id) || $(MODAL_ID + "-tool-" + tool.id + "-std");
      if (btn) {
        btn.classList.toggle("active", state.tool === tool.id);
        setToolPressed(btn, state.tool === tool.id);
      }
    });
  }

  // ---- Inline text editing ----------------------------------------------

  function beginTextEdit(textId) {
    if (state.readOnly) return;
    var t = state.textElements.find(function (x) { return x.id === textId; });
    if (!t) return;
    state.editingText = { id: textId };
    var b = textBounds(t);
    var input = document.createElement("textarea");
    input.id = MODAL_ID + "-text-editor";
    input.className = "whiteboard-text-editor";
    input.value = t.text || "";
    var stage = state.canvas ? state.canvas.parentNode : null;
    if (stage) {
      // The editor is a plain DOM element in screen space, so map the world
      // bounds through the current view (zoom + pan) to overlay it exactly.
      var v = state.view || { zoom: 1, panX: 0, panY: 0 };
      input.style.left = (b.x * v.zoom + v.panX) + "px";
      input.style.top = (b.y * v.zoom + v.panY) + "px";
      input.style.minWidth = Math.max(80, b.w * v.zoom) + "px";
      input.style.minHeight = Math.max(24, b.h * v.zoom) + "px";
      input.style.fontSize = ((t.size || 16) * v.zoom) + "px";
      input.style.color = t.color || "#e6e6e6";
      stage.appendChild(input);
      input.focus();
    }
    var commit = function () {
      if (!state.editingText) return;
      var el = state.textElements.find(function (x) { return x.id === textId; });
      if (el) {
        el.text = String(input.value || "").slice(0, 5000);
        state.dirty = true;
        replayStrokes();
        void persistSnapshot();
        broadcastMutation("text", el.id);
      }
      if (input.parentNode) input.parentNode.removeChild(input);
      state.editingText = null;
    };
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        if (input.parentNode) input.parentNode.removeChild(input);
        state.editingText = null;
      } else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) {
        commit();
      }
      ev.stopPropagation();
    });
  }

  function deleteSelection() {
    if (state.readOnly || !state.selection) return;
    var sel = state.selection;
    var id = sel.id;
    if (sel.kind === "shape") {
      state.shapes = state.shapes.filter(function (s) { return s.id !== id; });
      state.connectors = state.connectors.filter(function (c) {
        return !(c.from && c.from.shapeId === id) && !(c.to && c.to.shapeId === id);
      });
    } else if (sel.kind === "text") {
      state.textElements = state.textElements.filter(function (t) { return t.id !== id; });
    } else if (sel.kind === "connector") {
      state.connectors = state.connectors.filter(function (c) { return c.id !== id; });
    } else if (sel.kind === "frame") {
      state.frames = state.frames.filter(function (f) { return f.id !== id; });
    }
    clearSelection();
    state.dirty = true;
    replayStrokes();
    void persistSnapshot();
    broadcastOp("delete", { id: id, actor_id: currentUserId() });
  }


  return {
    TOOLS,
    selectTool,
    updateToolButtons,
    beginTextEdit,
    deleteSelection,
  };
}
