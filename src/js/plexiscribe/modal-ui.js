// Extracted verbatim from plexiscribe.js (lines 743-976)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { createEditor } from "../plexiscribe/editor.js";
import { buildHomeTab, buildInsertTab, buildLayoutTab, buildReviewTab, buildReferencesTab, wireRibbonActions } from "../plexiscribe/toolbar.js";
import { loadFromPlexiscribe } from "../plexiscribe/document.js";
import { clampMargin, countDocument, estimatePages, resolvePageDimensions } from "../plexiscribe/proofing.js";
import { renumberNotes } from "../plexiscribe/notes.js";
import { createRuler } from "../plexiscribe/ruler.js";

export function createModalUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const PHOSPHOR_ICON = ctx.PHOSPHOR_ICON;
  const state = ctx.state;
  function printDocument(...a) { return ctx.printDocument(...a); }
  function $(...a) { return ctx.$(...a); }
  function escapeHtmlText(...a) { return ctx.escapeHtmlText(...a); }
  function onEditorChange(...a) { return ctx.onEditorChange(...a); }
  function ensureOtClient(...a) { return ctx.ensureOtClient(...a); }
  function observeEditorMutations(...a) { return ctx.observeEditorMutations(...a); }
  function onEditorKeydown(...a) { return ctx.onEditorKeydown(...a); }
  function startSnapshotTimer(...a) { return ctx.startSnapshotTimer(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }
  function closePlexiscribe(...a) { return ctx.closePlexiscribe(...a); }
  function renderHeaderFooter(...a) { return ctx.renderHeaderFooter(...a); }
  function wireTableContextMenu(...a) { return ctx.wireTableContextMenu(...a); }
  function renderNotes(...a) { return ctx.renderNotes(...a); }

  const ruler = createRuler({
    state,
    MODAL_ID,
    onMarginsChange: (mm) => setMargins(mm),
  });

  // ---- Page Setup (Layout tab) ----

  function editorPageElement() {
    return state.editor && state.editor.element ? state.editor.element : null;
  }

  // Apply the current paper size, orientation, and margins to the page element.
  function applyPageSetup() {
    var el = editorPageElement();
    if (!el) return;
    var dims = resolvePageDimensions(state.pageSize, state.orientation);
    var m = clampMargin(state.margins);
    el.style.maxWidth = dims.width + "mm";
    el.style.width = "100%";
    el.style.minHeight = dims.height + "mm";
    el.style.padding = m + "mm";
    el.style.margin = "0 auto";
    ruler.refresh();
  }

  function setPageSize(id) {
    state.pageSize = String(id || "A4");
    applyPageSetup();
    if (typeof window.showToast === "function") {
      window.showToast("Page size: " + state.pageSize, "info");
    }
  }

  function setOrientation(orientation) {
    state.orientation = orientation === "landscape" ? "landscape" : "portrait";
    applyPageSetup();
    if (typeof window.showToast === "function") {
      window.showToast("Orientation: " + state.orientation, "info");
    }
  }

  function setMargins(mm) {
    state.margins = clampMargin(mm);
    applyPageSetup();
    if (typeof window.showToast === "function") {
      window.showToast("Margins: " + state.margins + " mm", "info");
    }
  }

  function showWordCount() {
    var el = editorPageElement();
    var text = el ? (el.innerText || "") : "";
    var counts = countDocument(text);
    var pages = estimatePages(counts.words);
    if (typeof window.showToast === "function") {
      window.showToast(
        counts.words + " words · " + counts.characters + " characters · " +
          counts.paragraphs + " paragraphs · " + pages + " page" + (pages === 1 ? "" : "s"),
        "info"
      );
    }
  }

  function changeZoom(delta) {
    state.zoom = Math.max(50, Math.min(200, state.zoom + (Number(delta) || 0)));
    var el = editorPageElement();
    if (el) {
      el.style.transform = "scale(" + (state.zoom / 100) + ")";
      el.style.transformOrigin = "top center";
    }
    updateStatusBar();
  }

  // ---- Ribbon Toolbar ----

  function buildRibbonToolbarHtml(editor) {
    var root = document.createElement("div");
    root.innerHTML =
      '<div class="plexiscribe-ribbon">' +
      '<div class="plexiscribe-ribbon-tabs">' +
      ['Home', 'Insert', 'Layout', 'References', 'Review'].map(function (name, i) {
        return '<button class="plexiscribe-ribbon-tab' + (i === 0 ? " active" : "") + '" data-tab="' + name.toLowerCase() + '">' + name + "</button>";
      }).join("") +
      "</div>" +
      '<div class="plexiscribe-ribbon-panels"></div>' +
      "</div>";

    var panelContainer = root.querySelector(".plexiscribe-ribbon-panels");
    panelContainer.appendChild(buildHomeTab(panelContainer, editor));
    panelContainer.appendChild(buildInsertTab(panelContainer, editor));
    panelContainer.appendChild(buildLayoutTab(panelContainer, editor));
    panelContainer.appendChild(buildReferencesTab(panelContainer, editor));
    panelContainer.appendChild(buildReviewTab(panelContainer, editor));

    return root.innerHTML;
   }

   // ---- Modal Setup ----

  function ensureModal(opts) {
    if ($(MODAL_ID)) return;

    var ribbonHtml = buildRibbonToolbarHtml(state.editor);

    var editorHtml =
      '<div class="plexiscribe-page-container plexiscribe-print-layout">' +
        '<div class="plexiscribe-ruler" id="' + MODAL_ID + '-ruler">' +
          '<div class="plexiscribe-ruler-scale"></div>' +
        "</div>" +
        '<div class="plexiscribe-editor-wrap" id="' + MODAL_ID + '-editor-wrap"></div>' +
        '<div class="plexiscribe-readonly-badge hidden" id="' + MODAL_ID + '-readonly">' +
          '<i class="ph ph-lock"></i> Read-only' +
        "</div>" +
      "</div>";

    var statusHtml =
      '<div class="plexiscribe-statusbar" id="' + MODAL_ID + '-status">' +
        '<span><i class="ph ph-text-t"></i> 0 words</span>' +
        '<span><i class="ph ph-scribble"></i> 0 chars</span>' +
        '<span><i class="ph ph-file"></i> Page 1</span>' +
        '<span><i class="ph ph-magnifying-glass-plus"></i> 100%</span>' +
      "</div>";

    var contentHtml = ribbonHtml + editorHtml + statusHtml;

    if (typeof window.ArtifactPanel !== "undefined" &&
        typeof window.ArtifactPanel.createPanel === "function") {
      window.ArtifactPanel.createPanel({
        modalId: MODAL_ID,
        title: state.artifact && state.artifact.title ? state.artifact.title : "Plexiscribe",
        icon: PHOSPHOR_ICON,
        contentHtml: contentHtml,
        attachTo: opts && opts.attachTo,
        onOpen: function () {
          var wrap = $(MODAL_ID + "-editor-wrap");
          if (wrap && !state.editor) {
            state.editor = createEditor(wrap);
            applyPageSetup();
            ruler.wire();
            renderHeaderFooter();
            if (state.artifact && state.artifact.payload && state.artifact.payload.document) {
              loadFromPlexiscribe(state.artifact.payload.document).then(function (loaded) {
                if (state.editor && loaded && loaded.doc) {
                  state.editor.setContent({ blocks: renumberNotes(loaded.doc.blocks) });
                  state.otClient = null;
                  ensureOtClient();
                  renderNotes();
                }
              });
            } else {
              renderNotes();
            }
            if (state.editor && state.editor.element) {
              state.editor.element.addEventListener("input", onEditorChange);
              state.editor.element.addEventListener("keydown", onEditorKeydown);
              observeEditorMutations();
            }
            wireRibbonActions($(MODAL_ID));
            wireTableContextMenu();
            updateStatusBar();
            if (!state.readOnly) {
              startSnapshotTimer();
            }
          }
        },
        onClose: closePlexiscribe,
      });
    } else {
      // Fallback: build modal directly (same pattern as whiteboard.js)
      var modal = document.createElement("div");
      modal.id = MODAL_ID;
      modal.className = "modal plexiscribe-modal hidden";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-label", "Plexiscribe Document Editor");
      modal.innerHTML =
        '<div class="modal-overlay" data-close></div>' +
        '<div class="modal-content plexiscribe-content">' +
          '<div class="plexiscribe-header">' +
            '<div class="plexiscribe-title-wrap">' +
              '<i class="ph ' + PHOSPHOR_ICON + '"></i>' +
              '<h2 id="' + MODAL_ID + '-title">' + escapeHtmlText(state.artifact && state.artifact.title ? state.artifact.title : "Plexiscribe") + '</h2>' +
            "</div>" +
            '<div class="plexiscribe-header-actions">' +
              '<span id="' + MODAL_ID + '-live" class="artifact-editor-live"></span>' +
              '<button class="icon-btn" id="' + MODAL_ID + '-print" title="Print" aria-label="Print"><i class="ph ph-printer"></i></button>' +
              '<button class="icon-btn" data-close title="Close" aria-label="Close"><i class="ph ph-x"></i></button>' +
            "</div>" +
          "</div>" +
          contentHtml +
        "</div>";
      document.body.appendChild(modal);

      modal.querySelectorAll("[data-close]").forEach(function (b) {
        b.addEventListener("click", closePlexiscribe);
      });
      var printBtn = $(MODAL_ID + "-print");
      if (printBtn) printBtn.addEventListener("click", printDocument);
      var overlay = modal.querySelector(".modal-overlay");
      if (overlay) overlay.addEventListener("click", closePlexiscribe);

      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && !state.closed) {
          closePlexiscribe();
        }
      });

      var wrap = $(MODAL_ID + "-editor-wrap");
      if (wrap && !state.editor) {
        state.editor = createEditor(wrap);
        applyPageSetup();
        renderHeaderFooter();
        if (state.artifact && state.artifact.payload && state.artifact.payload.document) {
          loadFromPlexiscribe(state.artifact.payload.document).then(function (loaded) {
            if (state.editor && loaded && loaded.doc) {
              state.editor.setContent({ blocks: renumberNotes(loaded.doc.blocks) });
              state.otClient = null;
              ensureOtClient();
              renderNotes();
            }
          });
        } else {
          renderNotes();
        }
        if (state.editor && state.editor.element) {
          state.editor.element.addEventListener("input", onEditorChange);
          state.editor.element.addEventListener("keydown", onEditorKeydown);
          observeEditorMutations();
        }
        wireRibbonActions(modal);
        updateStatusBar();
        if (!state.readOnly) {
          startSnapshotTimer();
        }
      }

      modal.classList.remove("hidden");
      modal.removeAttribute("aria-hidden");
    }
  }


  return {
    editorPageElement,
    applyPageSetup,
    setPageSize,
    setOrientation,
    setMargins,
    showWordCount,
    changeZoom,
    buildRibbonToolbarHtml,
    ensureModal,
  };
}
