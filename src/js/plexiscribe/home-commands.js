// Extracted verbatim from plexiscribe.js (lines 1767-1828)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { replaceSelectionText, getSelectedText, setLineSpacing, clearInlineFormatting, copyFormatting, applyFormattingSnapshot } from "../plexiscribe/format.js";
import { changeCase as changeTextCase } from "../plexiscribe/case.js";
import { setPainterPressed } from "./toolbar/painter-aria.js";

export function createHomeCommands(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const state = ctx.state;
  function openFindReplace(...a) { return ctx.openFindReplace(...a); }
  function setHeaderFooter(...a) { return ctx.setHeaderFooter(...a); }

  // ---- Home-tab editing commands (Word parity) ----------------------------

  function findReplace(showReplace) {
    openFindReplace(showReplace === true);
  }

  function changeCase(mode) {
    if (state.readOnly || !state.editor) return;
    var text = getSelectedText();
    if (!text) {
      if (typeof window.showToast === "function") window.showToast("Select text first.", "info");
      return;
    }
    replaceSelectionText(changeTextCase(text, mode));
    state.dirty = true;
  }

  function setLineSpacingCommand(spacing) {
    if (state.readOnly || !state.editor) return;
    setLineSpacing(state.editor.element, spacing);
    state.dirty = true;
  }

  function clearFormatting() {
    if (state.readOnly || !state.editor) return;
    clearInlineFormatting(state.editor.element);
    state.dirty = true;
  }

  var painterSnapshot = null;

  function formatPainter() {
    if (state.readOnly || !state.editor) return;
    if (painterSnapshot) {
      applyFormattingSnapshot(painterSnapshot);
      painterSnapshot = null;
      var painterBtn = document.querySelector('[data-action="format-painter"]');
      if (painterBtn) {
        painterBtn.classList.remove("active");
        setPainterPressed(painterBtn, false);
      }
    } else {
      painterSnapshot = copyFormatting();
      var btn = document.querySelector('[data-action="format-painter"]');
      if (btn) {
        btn.classList.add("active");
        setPainterPressed(btn, true);
      }
      if (typeof window.showToast === "function") window.showToast("Format copied. Select text to apply.", "info");
    }
  }

  function insertPageNumber() {
    if (state.readOnly) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    var header = document.querySelector(".plexiscribe-page-header");
    if (header && !header.classList.contains("hidden")) {
      // Place the page number in the footer by default (Word's bottom-of-page).
      var footerText = state.footerText ? state.footerText + "  {PAGE}" : "{PAGE}";
      setHeaderFooter(state.headerText, footerText);
      return;
    }
    var footerText = state.footerText ? state.footerText + "  {PAGE}" : "{PAGE}";
    setHeaderFooter(state.headerText, footerText);
  }


  return {
    findReplace,
    changeCase,
    setLineSpacingCommand,
    clearFormatting,
    painterSnapshot,
    formatPainter,
    insertPageNumber,
  };
}
