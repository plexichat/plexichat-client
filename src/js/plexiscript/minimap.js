// Extracted verbatim from plexiscript.js (lines 396-487)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, getView as getViewModule } from "../plexiscript/editor.js";

export function createMinimap(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }

  // ---- Minimap ------------------------------------------------------------

  function toggleMinimap() {
    state.showMinimap = !state.showMinimap;
    var btn = $(MODAL_ID + "-toggle-minimap");
    if (btn) btn.classList.toggle("active", state.showMinimap);
    renderMinimap();
  }

  function scheduleMinimapRefresh() {
    if (state.minimapTimer) clearTimeout(state.minimapTimer);
    state.minimapTimer = setTimeout(renderMinimap, 250);
  }

  // Sync the collaboration emit baseline with the current content and refresh
  // the minimap after any programmatic (non-typing) content change.
  function syncContentBaseline() {
    state.lastEmittedContent = getContentModule();
    state.activeSnippet = null;
    scheduleMinimapRefresh();
  }

  function renderMinimap() {
    var el = state.minimapEl;
    var view = getViewModule();
    if (!el || !view) return;
    if (!state.showMinimap) {
      el.style.display = "none";
      return;
    }
    el.style.display = "block";
    var code = el.querySelector(".plexiscript-minimap-code");
    var vp = el.querySelector(".plexiscript-minimap-viewport");
    if (!code) {
      code = document.createElement("pre");
      code.className = "plexiscript-minimap-code";
      el.appendChild(code);
    }
    if (!vp) {
      vp = document.createElement("div");
      vp.className = "plexiscript-minimap-viewport";
      el.appendChild(vp);
    }
    code.textContent = getContentModule();
    updateMinimapViewport();
  }

  function updateMinimapViewport() {
    var el = state.minimapEl;
    var view = getViewModule();
    if (!el || !view || !state.showMinimap) return;
    var code = el.querySelector(".plexiscript-minimap-code");
    var vp = el.querySelector(".plexiscript-minimap-viewport");
    if (!code || !vp) return;
    var scroller = view.scrollDOM;
    if (!scroller) return;
    var total = code.scrollHeight;
    if (!total) return;
    var scrollable = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    var ratioTop = scroller.scrollTop / scrollable;
    var ratioH = scroller.clientHeight / Math.max(1, scroller.scrollHeight);
    vp.style.top = Math.min(1, ratioTop) * total + "px";
    vp.style.height = Math.max(10, ratioH * total) + "px";
  }

  function wireMinimapInteraction() {
    var el = state.minimapEl;
    if (!el || el._minimapWired) return;
    el._minimapWired = true;
    var dragging = false;
    function scrollFromEvent(e) {
      var view = getViewModule();
      if (!view || !view.scrollDOM) return;
      var rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;
      var ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      var scroller = view.scrollDOM;
      scroller.scrollTop = ratio * (scroller.scrollHeight - scroller.clientHeight);
    }
    el.addEventListener("mousedown", function (e) {
      dragging = true;
      scrollFromEvent(e);
      e.preventDefault();
    });
    document.addEventListener("mousemove", function (e) {
      if (dragging) scrollFromEvent(e);
    });
    document.addEventListener("mouseup", function () {
      dragging = false;
    });
  }


  return {
    toggleMinimap,
    scheduleMinimapRefresh,
    syncContentBaseline,
    renderMinimap,
    updateMinimapViewport,
    wireMinimapInteraction,
  };
}
