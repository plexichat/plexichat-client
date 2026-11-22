// Extracted verbatim from whiteboard.js (lines 2086-2269)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

import { sanitizeRemoteTemplate, REMOTE_LIMITS } from "./remote.js";

export function createTemplatesUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }

  // ---- Template library --------------------------------------------------

  let templateSeq = 0;

  function nextTemplateId(prefix) {
    templateSeq += 1;
    return (prefix || "el") + "-" + Date.now() + "-" + templateSeq;
  }

  const TEMPLATES = [
    { id: "sticky", label: "Sticky note", icon: "ph-note-blank" },
    { id: "rect", label: "Rectangle", icon: "ph-square" },
    { id: "ellipse", label: "Ellipse", icon: "ph-circle" },
    { id: "triangle", label: "Triangle", icon: "ph-triangle" },
    { id: "diamond", label: "Diamond", icon: "ph-gem" },
    { id: "hexagon", label: "Hexagon", icon: "ph-hexagon" },
    { id: "star", label: "Star", icon: "ph-star" },
    { id: "cloud", label: "Cloud", icon: "ph-cloud" },
    { id: "database", label: "Database", icon: "ph-database" },
    { id: "document", label: "Document", icon: "ph-file-text" },
    { id: "chevron", label: "Chevron", icon: "ph-caret-right" },
    { id: "arrow", label: "Arrow", icon: "ph-arrow-right" },
    { id: "line", label: "Line", icon: "ph-minus" },
    { id: "text", label: "Text", icon: "ph-text-t" },
    { id: "flow", label: "Flow start", icon: "ph-flower" },
    { id: "flow-decision", label: "Flow decision", icon: "ph-git-branch" },
    { id: "flow-process", label: "Flow process", icon: "ph-rectangle" },
  ];

  function buildTemplateElements(templateId, x, y) {
    var color = state.color || "#e6e6e6";
    switch (templateId) {
      case "sticky":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "rect", x: x, y: y, w: 140, h: 110, color: "#ffd166", fill: "rgba(255,209,102,0.85)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 12, y: y + 12, text: "New note", color: "#3a2f0a", size: 15 },
          ],
        };
      case "ellipse":
        return { shapes: [{ id: nextTemplateId("sh"), type: "ellipse", x: x, y: y, w: 160, h: 100, color: color, width: 3 }], text: [] };
      case "arrow":
        return { shapes: [{ id: nextTemplateId("sh"), type: "arrow", x: x, y: y, w: 160, h: 0, color: color, fill: color, width: 3 }], text: [] };
      case "line":
        return { shapes: [{ id: nextTemplateId("sh"), type: "line", x: x, y: y, w: 160, h: 60, color: color, width: 3 }], text: [] };
      case "text":
        return { shapes: [], text: [{ id: nextTemplateId("tx"), x: x, y: y, text: "Text", color: color, size: 20 }] };
      case "flow":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "ellipse", x: x, y: y, w: 130, h: 60, color: "#29d99b", fill: "rgba(41,217,155,0.15)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 28, y: y + 18, text: "Start", color: "#e6e6f0", size: 15 },
          ],
        };
      case "flow-decision":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "diamond", x: x, y: y, w: 150, h: 90, color: "#ffd166", fill: "rgba(255,209,102,0.15)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 52, y: y + 36, text: "Decision?", color: "#e6e6f0", size: 14 },
          ],
        };
      case "flow-process":
        return {
          shapes: [
            { id: nextTemplateId("sh"), type: "rect", x: x, y: y, w: 150, h: 70, color: "#36c5ff", fill: "rgba(54,197,255,0.12)", width: 2 },
          ],
          text: [
            { id: nextTemplateId("tx"), x: x + 18, y: y + 26, text: "Process", color: "#e6e6f0", size: 14 },
          ],
        };
      case "triangle":
        return { shapes: [{ id: nextTemplateId("sh"), type: "triangle", x: x, y: y, w: 140, h: 120, color: color, width: 3 }], text: [] };
      case "diamond":
        return { shapes: [{ id: nextTemplateId("sh"), type: "diamond", x: x, y: y, w: 150, h: 90, color: color, width: 3 }], text: [] };
      case "hexagon":
        return { shapes: [{ id: nextTemplateId("sh"), type: "hexagon", x: x, y: y, w: 150, h: 110, color: color, width: 3 }], text: [] };
      case "star":
        return { shapes: [{ id: nextTemplateId("sh"), type: "star", x: x, y: y, w: 120, h: 120, color: color, width: 3 }], text: [] };
      case "cloud":
        return { shapes: [{ id: nextTemplateId("sh"), type: "cloud", x: x, y: y, w: 170, h: 110, color: color, fill: "rgba(230,230,230,0.08)", width: 3 }], text: [] };
      case "database":
        return { shapes: [{ id: nextTemplateId("sh"), type: "database", x: x, y: y, w: 130, h: 110, color: color, fill: "rgba(230,230,230,0.08)", width: 3 }], text: [] };
      case "document":
        return { shapes: [{ id: nextTemplateId("sh"), type: "document", x: x, y: y, w: 120, h: 150, color: color, fill: "rgba(230,230,230,0.08)", width: 3 }], text: [] };
      case "chevron":
        return { shapes: [{ id: nextTemplateId("sh"), type: "chevron", x: x, y: y, w: 150, h: 90, color: color, width: 3 }], text: [] };
      case "rect":
      default:
        return { shapes: [{ id: nextTemplateId("sh"), type: "rect", x: x, y: y, w: 160, h: 100, color: color, width: 3 }], text: [] };
    }
  }

  function insertTemplate(templateId) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") {
        window.showToast("This whiteboard is read-only.", "info");
      }
      return;
    }
    var canvas = state.canvas;
    var width = canvas ? (canvas.width / (window.devicePixelRatio || 1)) : 800;
    var height = canvas ? (canvas.height / (window.devicePixelRatio || 1)) : 600;
    var offset = (state.shapes.length + state.textElements.length) * 24;
    var x = Math.max(24, width / 2 - 80 + offset);
    var y = Math.max(24, height / 2 - 60 + offset);
    var built = buildTemplateElements(templateId, x, y);
    (built.shapes || []).forEach(function (s) { state.shapes.push(s); });
    (built.text || []).forEach(function (t) { state.textElements.push(t); });
    state.dirty = true;
    replayStrokes();
    closeTemplates();
    // Broadcast so peers render the same elements in real time.
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "template", {
        shapes: built.shapes || [],
        text_elements: built.text || [],
        actor_id: currentUserId(),
      });
    }
    void persistSnapshot();
  }

  function applyRemoteTemplate(op) {
    // A remote template op is untrusted data, not a locally built template:
    // bound and sanitize its elements before they enter board state.
    var clean = sanitizeRemoteTemplate(op);
    clean.shapes.forEach(function (s) {
      if (state.shapes.length < REMOTE_LIMITS.shapes) state.shapes.push(s);
    });
    clean.text_elements.forEach(function (t) {
      if (state.textElements.length < REMOTE_LIMITS.textElements) state.textElements.push(t);
    });
    replayStrokes();
  }

  function toggleTemplates() {
    if (state.templatesOpen) {
      closeTemplates();
      return;
    }
    closeTemplates();
    state.templatesOpen = true;
    var panel = document.createElement("div");
    panel.id = MODAL_ID + "-templates";
    panel.className = "whiteboard-templates";
    TEMPLATES.forEach(function (tpl) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "whiteboard-template-btn";
      btn.innerHTML = '<i class="ph ' + tpl.icon + '"></i><span>' + tpl.label + "</span>";
      btn.addEventListener("click", function () { insertTemplate(tpl.id); });
      panel.appendChild(btn);
    });
    document.body.appendChild(panel);
    var anchor = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
    if (anchor) {
      var rect = anchor.getBoundingClientRect();
      panel.style.top = (rect.bottom + 8) + "px";
      panel.style.left = Math.min(rect.left, window.innerWidth - 220) + "px";
    }
    setTimeout(function () {
      document.addEventListener("click", onTemplatesOutsideClick, true);
    }, 0);
  }

  function onTemplatesOutsideClick(e) {
    var panel = $(MODAL_ID + "-templates");
    if (!panel) {
      document.removeEventListener("click", onTemplatesOutsideClick, true);
      return;
    }
    if (panel.contains(e.target)) return;
    var btn = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
    if (btn && btn.contains(e.target)) return;
    closeTemplates();
  }

  function closeTemplates() {
    state.templatesOpen = false;
    var panel = $(MODAL_ID + "-templates");
    if (panel) panel.remove();
    document.removeEventListener("click", onTemplatesOutsideClick, true);
  }


  return {
    templateSeq,
    nextTemplateId,
    TEMPLATES,
    buildTemplateElements,
    insertTemplate,
    applyRemoteTemplate,
    toggleTemplates,
    onTemplatesOutsideClick,
    closeTemplates,
  };
}
