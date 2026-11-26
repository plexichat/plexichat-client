// Extracted verbatim from whiteboard.js (lines 2726-2957)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { unionBounds } from "../whiteboard/arrange.js";
import { sanitizeRemoteNote, REMOTE_LIMITS } from "./remote.js";
import { setMinimapPressed } from "./minimap-aria.js";
import { minimapPanFromKey, labelMinimap } from "./minimap-keyboard.js";

/**
 * Clamp a fixed-position overlay coordinate so its measured box stays inside
 * the viewport. Pure scalar helper so the geometry is testable without a DOM.
 *
 * The note popup used to clamp only its lower edge (`Math.max(8, ...)`) on the
 * vertical axis, so a comment anchored near the bottom of the board pushed the
 * editor below the fold, and the horizontal axis assumed a hard-coded 280px
 * width instead of the element's real measured size.
 *
 * @param {number} preferred - Desired viewport coordinate.
 * @param {number} size - Measured element size along this axis.
 * @param {number} viewport - Viewport extent along this axis.
 * @param {number} [margin=8] - Minimum inset from each edge.
 * @returns {number} Clamped coordinate.
 */
export function clampOverlayToViewport(preferred, size, viewport, margin = 8) {
  const inset = Math.max(0, Number(margin) || 0);
  const len = Math.max(0, Number(size) || 0);
  const extent = Math.max(0, Number(viewport) || 0);
  const coord = Number(preferred);
  const maxCoord = Math.max(inset, extent - len - inset);
  if (!Number.isFinite(coord)) return inset;
  return Math.min(Math.max(coord, inset), maxCoord);
}

export function createMinimapNotes(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  function replayStrokes(...a) { return ctx.replayStrokes(...a); }
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function currentUserName(...a) { return ctx.currentUserName(...a); }
  function redraw(...a) { return ctx.redraw(...a); }
  function shapeBounds(...a) { return ctx.shapeBounds(...a); }
  function textBounds(...a) { return ctx.textBounds(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function broadcastOp(...a) { return ctx.broadcastOp(...a); }
  function nextTemplateId(...a) { return ctx.nextTemplateId(...a); }
  function allSelectables(...a) { return ctx.allSelectables(...a); }

  // The popover moves focus into its textarea on open. Remember the control
  // that had focus so every dismissal path can hand focus back instead of
  // dropping it to <body>.
  var notePopupOpener = null;


  function contentBounds() {
    var boxes = [];
    (state.strokes || []).forEach(function (s) {
      (s.points || []).forEach(function (p) { boxes.push({ x: p.x, y: p.y, w: 0, h: 0 }); });
    });
    allSelectables().forEach(function (s) { boxes.push(s.bounds); });
    return unionBounds(boxes);
  }

  function renderMinimap() {
    if (!state.minimapVisible) return;
    var mini = $(MODAL_ID + "-minimap");
    if (!mini || !state.canvas) return;
    var mctx = mini.getContext("2d");
    var MW = mini.width;
    var MH = mini.height;
    var pad = 8;
    mctx.clearRect(0, 0, MW, MH);
    mctx.fillStyle = "rgba(12,12,18,0.72)";
    mctx.fillRect(0, 0, MW, MH);
    mctx.strokeStyle = "rgba(255,255,255,0.18)";
    mctx.strokeRect(0.5, 0.5, MW - 1, MH - 1);
    var cb = contentBounds();
    if (!cb) return;
    var scale = Math.min((MW - pad * 2) / Math.max(1, cb.w), (MH - pad * 2) / Math.max(1, cb.h));
    scale = Math.min(scale, 0.5);
    var ox = pad + ((MW - pad * 2) - cb.w * scale) / 2 - cb.x * scale;
    var oy = pad + ((MH - pad * 2) - cb.h * scale) / 2 - cb.y * scale;
    mctx.fillStyle = "rgba(54,197,255,0.35)";
    (state.shapes || []).forEach(function (s) {
      var b = shapeBounds(s);
      mctx.fillRect(ox + b.x * scale, oy + b.y * scale, Math.max(1, b.w * scale), Math.max(1, b.h * scale));
    });
    (state.images || []).forEach(function (im) {
      mctx.fillRect(ox + im.x * scale, oy + im.y * scale, Math.max(1, im.w * scale), Math.max(1, im.h * scale));
    });
    (state.textElements || []).forEach(function (t) {
      var b = textBounds(t);
      mctx.fillRect(ox + b.x * scale, oy + b.y * scale, Math.max(1, b.w * scale), Math.max(1, b.h * scale));
    });
    mctx.strokeStyle = "rgba(230,230,230,0.5)";
    (state.strokes || []).forEach(function (s) {
      var pts = s.points || [];
      if (!pts.length) return;
      mctx.beginPath();
      mctx.moveTo(ox + pts[0].x * scale, oy + pts[0].y * scale);
      for (var i = 1; i < pts.length; i++) mctx.lineTo(ox + pts[i].x * scale, oy + pts[i].y * scale);
      mctx.stroke();
    });
    // Viewport rectangle.
    var v = state.view || { zoom: 1, panX: 0, panY: 0 };
    var vx = -v.panX / v.zoom;
    var vy = -v.panY / v.zoom;
    var vw = (state.canvas.width / (window.devicePixelRatio || 1)) / v.zoom;
    var vh = (state.canvas.height / (window.devicePixelRatio || 1)) / v.zoom;
    mctx.strokeStyle = "#ffd166";
    mctx.lineWidth = 1.5;
    mctx.strokeRect(ox + vx * scale, oy + vy * scale, Math.max(2, vw * scale), Math.max(2, vh * scale));
  }

  function scheduleMinimap() {
    if (state.minimapTimer) return;
    state.minimapTimer = setTimeout(function () {
      state.minimapTimer = null;
      renderMinimap();
    }, 120);
  }

  function minimapPointer(e) {
    var mini = $(MODAL_ID + "-minimap");
    if (!mini || !state.canvas) return;
    var rect = mini.getBoundingClientRect();
    var cb = contentBounds();
    if (!cb) return;
    var MW = mini.width;
    var MH = mini.height;
    var pad = 8;
    var scale = Math.min((MW - pad * 2) / Math.max(1, cb.w), (MH - pad * 2) / Math.max(1, cb.h));
    scale = Math.min(scale, 0.5);
    var ox = pad + ((MW - pad * 2) - cb.w * scale) / 2 - cb.x * scale;
    var oy = pad + ((MH - pad * 2) - cb.h * scale) / 2 - cb.y * scale;
    var wx = (e.clientX - rect.left - ox) / scale;
    var wy = (e.clientY - rect.top - oy) / scale;
    var v = state.view;
    var vw = (state.canvas.width / (window.devicePixelRatio || 1)) / v.zoom;
    var vh = (state.canvas.height / (window.devicePixelRatio || 1)) / v.zoom;
    v.panX = -(wx - vw / 2) * v.zoom;
    v.panY = -(wy - vh / 2) * v.zoom;
    redraw();
    renderMinimap();
  }

  // Dragging the minimap fires pointermove far more often than the browser
  // paints. Each minimapPointer call re-reads layout (getBoundingClientRect,
  // contentBounds), recomputes the world mapping and repaints both the board
  // and the minimap canvas. Coalesce a drag burst into one animation frame,
  // keeping the latest pointer position so the final frame paints the newest
  // target. The initial pointerdown still calls minimapPointer synchronously.
  var minimapDragFrame = 0;
  var minimapDragClientX = 0;
  var minimapDragClientY = 0;
  var scheduleMinimapFrame = (typeof globalThis.requestAnimationFrame === 'function')
    ? globalThis.requestAnimationFrame.bind(globalThis)
    : (cb) => setTimeout(cb, 0);
  function applyMinimapDrag() {
    minimapDragFrame = 0;
    minimapPointer({ clientX: minimapDragClientX, clientY: minimapDragClientY });
  }
  function scheduleMinimapDrag(e) {
    minimapDragClientX = e && e.clientX;
    minimapDragClientY = e && e.clientY;
    if (minimapDragFrame) return;
    minimapDragFrame = scheduleMinimapFrame(applyMinimapDrag);
  }

  /**
   * Give the pointer-only minimap canvas a keyboard equivalent. Both builders
   * (lifecycle.js and open-close.js) call this once, right after their
   * pointerdown wiring, so the canvas is already in the DOM. The arrow-key
   * path mutates the same live `state.view` object as minimapPointer and
   * repaints both the board and the minimap canvas.
   */
  function wireMinimapKeyboard() {
    var mini = $(MODAL_ID + "-minimap");
    if (!mini || mini._minimapKeyboardWired) return;
    mini._minimapKeyboardWired = true;
    labelMinimap(mini);
    mini.addEventListener("keydown", function (e) {
      if (!e || e.altKey || e.ctrlKey || e.metaKey) return;
      var next = minimapPanFromKey(state.view, e.key);
      if (!next) return;
      if (typeof e.preventDefault === "function") e.preventDefault();
      state.view.panX = next.panX;
      state.view.panY = next.panY;
      redraw();
      renderMinimap();
    });
  }

  function toggleMinimap() {
    state.minimapVisible = !state.minimapVisible;
    var mini = $(MODAL_ID + "-minimap");
    if (mini) mini.classList.toggle("hidden", !state.minimapVisible);
    var btn = $(MODAL_ID + "-minimap-btn");
    if (btn) {
      btn.classList.toggle("active", state.minimapVisible);
      setMinimapPressed(btn, state.minimapVisible);
    }
    // The standard whiteboard template uses a suffixed id; keep its visual
    // and ARIA pressed state in lockstep with the modular toggle as well.
    var stdBtn = $(MODAL_ID + "-minimap-btn-std");
    if (stdBtn) {
      stdBtn.classList.toggle("active", state.minimapVisible);
      setMinimapPressed(stdBtn, state.minimapVisible);
    }
    if (state.minimapVisible) renderMinimap();
  }

  // ---- Board comments (notes) -------------------------------------------

  function addNoteAt(x, y) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") {
        window.showToast("This whiteboard is read-only.", "info");
      }
      return;
    }
    var note = {
      id: nextTemplateId("nt"),
      x: Math.round(x),
      y: Math.round(y),
      text: "",
      author: currentUserName(),
      ts: Date.now(),
      color: "#ffd166",
      resolved: false,
    };
    state.notes.push(note);
    state.dirty = true;
    replayStrokes();
    void persistSnapshot();
    broadcastOp("note", { note: note, actor_id: currentUserId() });
    openNotePopup(note.id);
  }

  function openNotePopup(noteId) {
    closeNotePopup();
    var prior = document.activeElement;
    notePopupOpener = (prior && prior !== document.body && prior.isConnected !== false) ? prior : null;
    var note = state.notes.find(function (n) { return n.id === noteId; });
    if (!note) return;
    var popup = document.createElement("div");
    popup.id = MODAL_ID + "-note-popup";
    popup.className = "whiteboard-note-popup";
    var textarea = document.createElement("textarea");
    textarea.placeholder = "Comment on the board...";
    textarea.setAttribute("aria-label", "Comment on the board");
    textarea.value = note.text;
    var head = document.createElement("div");
    head.className = "whiteboard-note-head";
    var author = document.createElement("span");
    author.textContent = note.author || "Comment";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.setAttribute("aria-label", "Close note popup");
    closeBtn.innerHTML = '<i class="ph ph-x"></i>';
    closeBtn.addEventListener("click", closeNotePopup);
    head.appendChild(author);
    head.appendChild(closeBtn);
    var actions = document.createElement("div");
    actions.className = "whiteboard-note-actions";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-sm";
    saveBtn.textContent = "Save";
    saveBtn.addEventListener("click", function () {
      note.text = String(textarea.value || "").slice(0, 5000);
      note.ts = Date.now();
      state.dirty = true;
      replayStrokes();
      void persistSnapshot();
      broadcastOp("note", { note: note, actor_id: currentUserId() });
      closeNotePopup();
    });
    var resolveBtn = document.createElement("button");
    resolveBtn.type = "button";
    resolveBtn.className = "btn btn-secondary btn-sm";
    resolveBtn.textContent = note.resolved ? "Reopen" : "Resolve";
    resolveBtn.addEventListener("click", function () {
      note.resolved = !note.resolved;
      state.dirty = true;
      replayStrokes();
      void persistSnapshot();
      broadcastOp("note", { note: note, actor_id: currentUserId() });
      closeNotePopup();
    });
    var delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger btn-sm";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", function () {
      state.notes = state.notes.filter(function (n) { return n.id !== noteId; });
      state.dirty = true;
      replayStrokes();
      void persistSnapshot();
      broadcastOp("delete", { id: noteId, actor_id: currentUserId() });
      closeNotePopup();
    });
    actions.appendChild(saveBtn);
    actions.appendChild(resolveBtn);
    actions.appendChild(delBtn);
    popup.appendChild(head);
    popup.appendChild(textarea);
    popup.appendChild(actions);
    document.body.appendChild(popup);
    var stage = state.canvas ? state.canvas.parentNode : null;
    if (stage) {
      var v = state.view || { zoom: 1, panX: 0, panY: 0 };
      popup.style.left = clampOverlayToViewport(
        (note.x * v.zoom + v.panX) + 14,
        popup.offsetWidth || 260,
        window.innerWidth,
      ) + "px";
      popup.style.top = clampOverlayToViewport(
        (note.y * v.zoom + v.panY) - 20,
        popup.offsetHeight || 180,
        window.innerHeight,
      ) + "px";
    }
    textarea.focus();
    setTimeout(function () {
      document.addEventListener("mousedown", onNotePopupOutside, true);
    }, 0);
  }

  function onNotePopupOutside(e) {
    var popup = $(MODAL_ID + "-note-popup");
    if (!popup) {
      document.removeEventListener("mousedown", onNotePopupOutside, true);
      return;
    }
    if (popup.contains(e.target)) return;
    closeNotePopup();
  }

  function closeNotePopup() {
    var popup = $(MODAL_ID + "-note-popup");
    if (popup) popup.remove();
    document.removeEventListener("mousedown", onNotePopupOutside, true);
    var opener = notePopupOpener;
    notePopupOpener = null;
    if (opener && opener.isConnected !== false && typeof opener.focus === "function") {
      opener.focus();
    }
  }

  function applyRemoteNote(op) {
    var clean = sanitizeRemoteNote(op && op.note);
    if (!clean) return;
    var existing = state.notes.find(function (n) { return n.id === clean.id; });
    if (existing) Object.assign(existing, clean);
    else if (state.notes.length < REMOTE_LIMITS.notes) state.notes.push(clean);
    replayStrokes();
  }


  return {
    contentBounds,
    renderMinimap,
    scheduleMinimap,
    minimapPointer,
    scheduleMinimapDrag,
    wireMinimapKeyboard,
    toggleMinimap,
    addNoteAt,
    openNotePopup,
    onNotePopupOutside,
    closeNotePopup,
    applyRemoteNote,
  };
}
