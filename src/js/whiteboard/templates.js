// Extracted verbatim from whiteboard.js (lines 2086-2269)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

import { sanitizeRemoteTemplate, REMOTE_LIMITS } from "./remote.js";

/**
 * Edge-aware placement for the fixed template picker panel.
 *
 * `toggleTemplates()` used to write `top = rect.bottom + 8` and
 * `left = Math.min(rect.left, innerWidth - 220)` unconditionally. The picker is
 * a fixed, unbounded column of 17 buttons (~660px tall) with no max-height and
 * no scroll, so a toolbar button anywhere but the very top of the viewport
 * left most of the list below the fold and its lower templates unreachable.
 * The hard-coded 220px horizontal guess also had no lower bound.
 *
 * Keep the "open below, left-aligned with the button" look when it fits, flip
 * above the button when that has room, and otherwise clamp the panel fully
 * inside the viewport. Plain numbers in / plain numbers out, so the boundary
 * cases are testable without constructing a DOM.
 *
 * @param {{left:number, top:number, right:number, bottom:number}} anchor
 * @param {{width:number, height:number}} panel
 * @param {{width:number, height:number}} viewport
 * @param {number} [gap=8] - Gap kept between the button and the panel.
 * @param {number} [margin=8] - Minimum inset from a viewport edge.
 * @returns {{left:number, top:number}}
 */
export function resolveTemplatePanelPosition(anchor, panel, viewport, gap = 8, margin = 8) {
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const aLeft = num(anchor?.left);
  const aTop = num(anchor?.top);
  const aBottom = num(anchor?.bottom);
  const pWidth = num(panel?.width);
  const pHeight = num(panel?.height);
  const vWidth = num(viewport?.width);
  const vHeight = num(viewport?.height);
  const g = num(gap);
  const inset = Math.max(0, num(margin));

  // Horizontal: left-align with the button (the old `Math.min(rect.left,
  // innerWidth - 220)` rule), then clamp against the panel's real width. The
  // old guess could push the panel past the right edge on a narrow viewport.
  const maxLeft = Math.max(inset, vWidth - pWidth - inset);
  const left = Math.min(Math.max(aLeft, inset), maxLeft);

  // Vertical: prefer below the button, flip above when that has room, and
  // clamp as a last resort so no template button is ever left off-screen.
  const maxTop = Math.max(inset, vHeight - pHeight - inset);
  const belowTop = aBottom + g;
  if (Number.isFinite(belowTop) && belowTop + pHeight <= vHeight - inset) {
    return { left, top: belowTop };
  }
  const aboveTop = aTop - pHeight - g;
  if (Number.isFinite(aboveTop) && aboveTop >= inset) {
    return { left, top: Math.min(aboveTop, maxTop) };
  }
  return { left, top: Math.min(Math.max(belowTop, inset), maxTop) };
}

/**
 * Resolve a keypress for the whiteboard template picker, an ARIA menu of
 * template choices. Escape dismisses the menu and restores focus to its
 * trigger; arrows/Home/End move one roving tab stop; Enter/Space activate.
 * Plain scalars in / plain scalars out, so keyboard behaviour is testable
 * without constructing a DOM.
 *
 * @param {string} key
 * @param {number} count number of template menuitems
 * @param {number} active current roving index
 */
export function resolveTemplateMenuKey(key, count, active = 0) {
  const base = {
    active,
    activate: false,
    close: false,
    restoreFocus: false,
    preventDefault: false,
    stopPropagation: false,
  };
  // Dismissal must work even for an empty menu, and Escape must never bubble
  // to the whiteboard's global handler (which would close the whole board).
  if (key === 'Escape') {
    return { ...base, close: true, restoreFocus: true, preventDefault: true, stopPropagation: true };
  }
  if (key === 'Tab') return { ...base, close: true };
  if (!Number.isFinite(count) || count <= 0) return base;
  const wrap = (i) => ((i % count) + count) % count;
  switch (key) {
    case 'ArrowDown': return { ...base, active: wrap(active + 1), preventDefault: true };
    case 'ArrowUp': return { ...base, active: wrap(active - 1), preventDefault: true };
    case 'Home': return { ...base, active: 0, preventDefault: true };
    case 'End': return { ...base, active: count - 1, preventDefault: true };
    case 'Enter':
    case ' ':
      // preventDefault suppresses the native button click so activation
      // below fires exactly once.
      return { ...base, activate: true, preventDefault: true };
    default: return base;
  }
}

export function createTemplatesUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  // Keyboard state for the template picker (an ARIA menu with one roving tab
  // stop). Reset on every open so a stale index never survives a close.
  let templateButtons = [];
  let templateActiveIndex = 0;
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }

  // The Templates button is a disclosure for the picker menu: it must
  // announce the popup and name the whole menu while it exists. The menu
  // node is removed (not hidden) on close, so closeTemplates retracts
  // aria-expanded and drops aria-controls rather than leaving a stale
  // reference to a missing id (the artifacts create-menu pattern). Either
  // trigger variant (modal / standalone) is resolved dynamically here.
  function syncTemplatesTrigger(open) {
    var trigger = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
    if (!trigger || typeof trigger.setAttribute !== "function") return;
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      trigger.setAttribute("aria-controls", MODAL_ID + "-templates");
    } else if (typeof trigger.removeAttribute === "function") {
      trigger.removeAttribute("aria-controls");
    }
  }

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
    // The picker is a menu of template choices, not a passive list: expose it
    // as one and give it a single roving tab stop so arrow keys move between
    // templates instead of the user tabbing through all of them.
    panel.setAttribute("role", "menu");
    panel.setAttribute("aria-label", "Insert template");
    templateButtons = [];
    templateActiveIndex = 0;
    TEMPLATES.forEach(function (tpl, index) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "whiteboard-template-btn";
      btn.setAttribute("role", "menuitem");
      btn.tabIndex = index === 0 ? 0 : -1;
      btn.innerHTML = '<i class="ph ' + tpl.icon + '"></i><span>' + tpl.label + "</span>";
      btn.addEventListener("click", function () { insertTemplate(tpl.id); });
      btn.addEventListener("focus", function () {
        templateActiveIndex = index;
        templateButtons.forEach(function (other, i) { other.tabIndex = i === index ? 0 : -1; });
      });
      panel.appendChild(btn);
      templateButtons.push(btn);
    });
    document.body.appendChild(panel);
    syncTemplatesTrigger(true);
    panel.addEventListener("keydown", onTemplatesKeydown);
    var anchor = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
    if (anchor) {
      var rect = anchor.getBoundingClientRect();
      var pos = resolveTemplatePanelPosition(
        { left: rect.left, top: rect.top, bottom: rect.bottom },
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      panel.style.top = pos.top + "px";
      panel.style.left = pos.left + "px";
    }
    // Move focus into the menu so arrow keys have a starting point; Tab out
    // of the open menu dismisses it and keeps the user moving forward.
    templateButtons[0]?.focus();
    setTimeout(function () {
      document.addEventListener("click", onTemplatesOutsideClick, true);
    }, 0);
  }

  function onTemplatesKeydown(e) {
    var result = resolveTemplateMenuKey(e.key, templateButtons.length, templateActiveIndex);
    if (result.preventDefault) e.preventDefault();
    // Escape must not reach the whiteboard's global handler, which would
    // close the entire board instead of just this menu.
    if (result.stopPropagation) e.stopPropagation();
    if (result.close) {
      closeTemplates(result.restoreFocus);
      return;
    }
    if (result.active !== templateActiveIndex) {
      templateActiveIndex = result.active;
      templateButtons.forEach(function (btn, i) { btn.tabIndex = i === templateActiveIndex ? 0 : -1; });
      templateButtons[templateActiveIndex]?.focus();
    }
    if (result.activate) templateButtons[templateActiveIndex]?.click();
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

  function closeTemplates(restoreFocus = false) {
    state.templatesOpen = false;
    var panel = $(MODAL_ID + "-templates");
    var focusInside = panel && panel.contains && panel.contains(document.activeElement);
    if (panel) {
      panel.removeEventListener("keydown", onTemplatesKeydown);
      panel.remove();
    }
    document.removeEventListener("click", onTemplatesOutsideClick, true);
    syncTemplatesTrigger(false);
    // Removing a focused menuitem drops focus to <body>; hand it back to the
    // trigger so keyboard users keep their place on Escape and activation.
    if (restoreFocus || focusInside) {
      var trigger = $(MODAL_ID + "-templates-btn") || $(MODAL_ID + "-templates-btn-std");
      trigger?.focus?.();
    }
    templateButtons = [];
    templateActiveIndex = 0;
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
