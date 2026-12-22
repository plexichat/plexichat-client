// Extracted verbatim from plexiscript.js (lines 2125-2251)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.

export function createLifecycle(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function PHOSPHOR_ICON(...a) { return ctx.PHOSPHOR_ICON(...a); }
  function $(...a) { return ctx.$(...a); }
  function escapeHtmlText(...a) { return ctx.escapeHtmlText(...a); }
  function createEditor(...a) { return ctx.createEditor(...a); }
  function buildToolbarHtml(...a) { return ctx.buildToolbarHtml(...a); }
  function wireToolbarActions(...a) { return ctx.wireToolbarActions(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }
  function loadFromPayload(...a) { return ctx.loadFromPayload(...a); }
  function startSnapshotTimer(...a) { return ctx.startSnapshotTimer(...a); }
  function closePlexiscript(...a) { return ctx.closePlexiscript(...a); }

  // ---- Modal Lifecycle ----

   function ensureModal(opts) {
     if ($(MODAL_ID)) return;

     var toolbarHtml = buildToolbarHtml();

     var editorHtml =
       '<div class="plexiscript-file-tabs" id="' + MODAL_ID + '-file-tabs"></div>' +
       '<div class="plexiscript-container" id="' + MODAL_ID + '-container">' +
       '</div>' +
       '<div class="plexiscript-terminal hidden" id="' + MODAL_ID + '-terminal">' +
         '<div class="plexiscript-terminal-head">' +
           '<span>Terminal</span>' +
           '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-terminal-clear" title="Clear" aria-label="Clear"><i class="ph ph-trash"></i></button>' +
         '</div>' +
         '<div class="plexiscript-terminal-out" id="' + MODAL_ID + '-terminal-out" tabindex="0" role="region" aria-label="Terminal output"></div>' +
         '<div class="plexiscript-terminal-inputrow">' +
           '<span class="plexiscript-terminal-prompt">&gt;</span>' +
           '<input type="text" class="plexiscript-terminal-input" id="' + MODAL_ID + '-terminal-input" placeholder="Evaluate a JS expression…" aria-label="Evaluate a JS expression" />' +
         '</div>' +
       '</div>';

     var statusHtml =
       '<div class="plexiscript-statusbar" id="' + MODAL_ID + '-status">' +
         '<span><i class="ph ph-file-code"></i> ' + escapeHtmlText(state.filename) + '</span>' +
       '</div>';

     var contentHtml = toolbarHtml + editorHtml + statusHtml;

     if (typeof window.ArtifactPanel === "undefined") {
       _createFallbackModal(contentHtml);
       return;
     }

     window.ArtifactPanel.createPanel({
       modalId: MODAL_ID,
       title: state.artifact && state.artifact.title ? state.artifact.title : "Plexiscript",
       icon: PHOSPHOR_ICON("code"),
       contentHtml: contentHtml,
       attachTo: opts && opts.attachTo,
       onOpen: function () {
         var container = $(MODAL_ID + "-container");
           if (container && !state.editor) {
             createEditor(container);
             if (state.artifact && state.artifact.payload) {
               loadFromPayload(state.artifact.payload);
             } else {
               updateStatusBar();
             }
             wireToolbarActions();
             if (state.artifact && state.artifact.payload) {
               var payload = state.artifact.payload;
               if (payload.source) loadFromPayload(payload);
             }
             if (!state.readOnly) {
               startSnapshotTimer();
             }
           }
       },
       onClose: closePlexiscript,
     });
   }

   function _createFallbackModal(contentHtml) {
     var overlay = document.createElement('div');
     overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:var(--z-modal,1000);display:flex;align-items:center;justify-content:center;';
     overlay.id = MODAL_ID + '-overlay';

      var modal = document.createElement('div');
      modal.style.cssText = 'position:relative;background:#1e1e2e;border-radius:8px;box-shadow:0 20px 60px rgba(0,0,0,0.5);max-width:90vw;max-height:90vh;width:800px;display:flex;flex-direction:column;overflow:hidden;border:1px solid #313244;';

     var header = document.createElement('div');
     header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:#1e1e2e;color:#fff;cursor:move;user-select:none;';
     header.innerHTML = '<span style="font-weight:bold;user-select:text;">Plexiscript</span>';

     var closeBtnEl = document.createElement('button');
     closeBtnEl.style.cssText = 'background:none;border:none;color:#fff;cursor:pointer;font-size:18px;padding:4px 8px;';
     closeBtnEl.setAttribute('aria-label', 'Close Plexiscript modal');
     closeBtnEl.textContent = '\u00d7';
     closeBtnEl.addEventListener('click', closePlexiscript);
     header.appendChild(closeBtnEl);

     var body = document.createElement('div');
     body.style.cssText = 'flex:1;overflow:auto;background:#1e1e2e;';
     body.innerHTML = contentHtml;

     modal.appendChild(header);
     modal.appendChild(body);
     overlay.appendChild(modal);

     var offsetX = 0, offsetY = 0, isDragging = false;
     // Coalesce the drag burst into one animation frame. mousemove fires far
     // more often than paint and each run writes inline styles, so keep the
     // latest pointer position and apply it once per frame (last event wins).
     var dragFrame = 0;
     var dragClientX = 0;
     var dragClientY = 0;
     var scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
       ? globalThis.requestAnimationFrame.bind(globalThis)
       : (cb) => setTimeout(cb, 0);
     var cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
       ? globalThis.cancelAnimationFrame.bind(globalThis)
       : clearTimeout;
     function applyDrag() {
       modal.style.left = (dragClientX - offsetX) + 'px';
       modal.style.top = (dragClientY - offsetY) + 'px';
     }
     header.addEventListener('mousedown', function (e) {
       isDragging = true;
       offsetX = e.clientX - modal.offsetLeft;
       offsetY = e.clientY - modal.offsetTop;
     });
     document.addEventListener('mousemove', function (e) {
       if (!isDragging) return;
       dragClientX = e.clientX;
       dragClientY = e.clientY;
       if (dragFrame) return;
       dragFrame = scheduleFrame(function () {
         dragFrame = 0;
         applyDrag();
       });
     });
     document.addEventListener('mouseup', function () {
       isDragging = false;
       if (dragFrame) { try { cancelFrame(dragFrame); } catch (e) {} dragFrame = 0; }
     });

     document.body.appendChild(overlay);

     state._fallbackOverlay = overlay;
     state._fallbackModal = modal;

     setTimeout(function () {
       var container = $(MODAL_ID + "-container");
         if (container && !state.editor) {
           createEditor(container);
           if (state.artifact && state.artifact.payload) {
             loadFromPayload(state.artifact.payload);
           } else {
             updateStatusBar();
           }
           wireToolbarActions();
           if (!state.readOnly) {
             startSnapshotTimer();
           }
         }
       }, 100);
   }


  return {
    ensureModal,
    _createFallbackModal,
  };
}
