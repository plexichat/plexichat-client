// Extracted verbatim from plexiscript.js (lines 396-487)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, getView as getViewModule } from "../plexiscript/editor.js";
import { clamp01, scrollTopFromRatio, lineFromRatio, viewportRect } from "../plexiscript/minimap-math.js";
import { setTogglePressed } from "../plexiscript/toggle-aria.js";
import { minimapScrollFromKey, labelMinimap } from "../plexiscript/minimap-keyboard.js";

export function createMinimap(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }

  // Embedders/tests may inject lazy editor delegates; production callers fall
  // back to the real editor module so initialization order stays late.
  function getView() {
    return typeof ctx.getView === 'function' ? ctx.getView() : getViewModule();
  }
  function getContent() {
    return typeof ctx.getContent === 'function' ? ctx.getContent() : getContentModule();
  }

  // ---- Minimap ------------------------------------------------------------

  function toggleMinimap() {
    state.showMinimap = !state.showMinimap;
    var btn = $(MODAL_ID + "-toggle-minimap");
    if (btn) {
      btn.classList.toggle("active", state.showMinimap);
      setTogglePressed(btn, state.showMinimap);
    }
    renderMinimap();
  }

  function scheduleMinimapRefresh() {
    if (state.minimapTimer) clearTimeout(state.minimapTimer);
    state.minimapTimer = setTimeout(renderMinimap, 250);
  }

  // Sync the collaboration emit baseline with the current content and refresh
  // the minimap after any programmatic (non-typing) content change.
  function syncContentBaseline() {
    state.lastEmittedContent = getContent();
    state.activeSnippet = null;
    scheduleMinimapRefresh();
  }

  function renderMinimap() {
    var el = state.minimapEl;
    var view = getView();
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
    code.textContent = getContent();
    updateMinimapViewport();
  }

  function updateMinimapViewport() {
    var el = state.minimapEl;
    var view = getView();
    if (!el || !view || !state.showMinimap) return;
    var code = el.querySelector(".plexiscript-minimap-code");
    var vp = el.querySelector(".plexiscript-minimap-viewport");
    if (!code || !vp) return;
    var scroller = view.scrollDOM;
    if (!scroller) return;
    var total = code.scrollHeight;
    if (!total) return;
    var rect = viewportRect(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight, total);
    vp.style.top = rect.top + "px";
    vp.style.height = rect.height + "px";
    var marker = el.querySelector(".plexiscript-minimap-marker");
    if (!marker) {
      marker = document.createElement("div");
      marker.className = "plexiscript-minimap-marker";
      el.appendChild(marker);
    }
    var lineCount = getContent().split("\n").length;
    var ratio = (scroller.scrollTop + scroller.clientHeight / 2) / Math.max(1, scroller.scrollHeight);
    marker.style.top = clamp01(ratio) * total + "px";
    marker.textContent = "line " + lineFromRatio(clamp01(ratio), lineCount);
  }

  function wireMinimapInteraction() {
    var el = state.minimapEl;
    if (!el || el._minimapWired) return;
    el._minimapWired = true;
    var dragging = false;
    var dragFrame = 0;
    var dragClientY = 0;
    var scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : (cb) => setTimeout(cb, 0);
    function scrollFromEvent(e) {
      var view = getView();
      if (!view || !view.scrollDOM) return;
      var rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;
      var code = el.querySelector(".plexiscript-minimap-code");
      var mapHeight = code ? code.scrollHeight : rect.height;
      var ratio = clamp01((e.clientY - rect.top) / rect.height);
      var scroller = view.scrollDOM;
      // Clicking a line centers it in the editor viewport.
      var lineCount = getContent().split("\n").length;
      var line = lineFromRatio(ratio, lineCount) - 1;
      var lineHeight = scroller.scrollHeight / Math.max(1, lineCount);
      var target = line * lineHeight - scroller.clientHeight / 2;
      scroller.scrollTop = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, target));
      void mapHeight;
      updateMinimapViewport();
    }
    // A drag fires mousemove far more often than paint. Each scrollFromEvent
    // re-reads layout (getBoundingClientRect, scrollHeight, clientHeight),
    // recomputes the content lines, writes scrollTop and refreshes the viewport
    // marker. Coalesce a burst into one run per animation frame; keep the
    // one-off mousedown synchronous so a plain click still scrolls immediately.
    function scheduleDragScroll(e) {
      dragClientY = e.clientY;
      if (dragFrame) return;
      dragFrame = scheduleFrame(function () {
        dragFrame = 0;
        scrollFromEvent({ clientY: dragClientY });
      });
    }
    el.addEventListener("mousedown", function (e) {
      dragging = true;
      scrollFromEvent(e);
      e.preventDefault();
    });
    document.addEventListener("mousemove", function (e) {
      if (dragging) scheduleDragScroll(e);
    });
    document.addEventListener("mouseup", function () {
      dragging = false;
    });
    el.addEventListener("wheel", function (e) {
      var view = getView();
      if (!view || !view.scrollDOM) return;
      e.preventDefault();
      view.scrollDOM.scrollTop += e.deltaY > 0 ? 40 : -40;
      updateMinimapViewport();
    }, { passive: false });

    // The minimap used to be pointer/wheel-only: keyboard and screen-reader
    // users had no way to scroll the document from it. Give it a tab stop and
    // an arrow-key path that writes the same scrollTop + viewport refresh as
    // the pointer and wheel handlers above.
    labelMinimap(el);
    el.addEventListener("keydown", function (e) {
      if (!e || e.altKey || e.ctrlKey || e.metaKey) return;
      var view = getView();
      if (!view || !view.scrollDOM) return;
      var scroller = view.scrollDOM;
      var max = Math.max(0, (Number(scroller.scrollHeight) || 0) - (Number(scroller.clientHeight) || 0));
      var next = minimapScrollFromKey(scroller.scrollTop, e.key, max);
      if (next == null) return;
      if (typeof e.preventDefault === "function") e.preventDefault();
      scroller.scrollTop = next;
      updateMinimapViewport();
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
