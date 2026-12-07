// Extracted verbatim from plexiscribe.js (lines 683-741)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { serializeToPlexiscribe } from "../plexiscribe/document.js";
import { updatePageCount } from "../plexiscribe/page-layout.js";
import { announceSaveStatus } from "./save-live-status.js";
import {
  wordCountLabel,
  charCountLabel,
  announceCount,
} from "./count-live-status.js";

export function createPersistUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const SNAPSHOT_INTERVAL_MS = ctx.SNAPSHOT_INTERVAL_MS;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function ensureOtClient(...a) { return ctx.ensureOtClient(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }

  function escapeStatusText(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  // ---- Snapshot Persistence ----

  async function persistSnapshot(force) {
    if (!state.artifactId || state.readOnly || state.closed || !state.editor) return;
    // Bounded persistence: skip the (expensive) full-document serialize and
    // upload unless the document changed since the last flush. This replaces
    // the old unconditional 10s full-payload replacement with a write-on-
    // change model, so idle collaborators never clobber each other.
    if (!force && !state.dirty) return;
    ensureOtClient();
    var docData = serializeToPlexiscribe(
      state.otClient && state.otClient.doc ? state.otClient.doc : state.editor.getContent()
    );
    // Merge (not replace) the payload so any other keys the server or other
    // editors rely on survive, and record the last applied op seq so the next
    // load can resume replay from this snapshot's exact position.
    var existing = (state.artifact && state.artifact.payload) || {};
    var payload = Object.assign({}, existing, {
      document: docData,
      comments: state.comments || [],
      header: state.headerText || "",
      footer: state.footerText || "",
      seq: state.lastAppliedSeq || 0,
      updated_at: Date.now(),
    });
     state.saving = true;
     state.saveFailed = false;
     updateStatusBar();
     try {
       if (typeof window.PlexiAPI !== "undefined" &&
           typeof window.PlexiAPI.updateArtifact === "function") {
         var res = await window.PlexiAPI.updateArtifact(state.artifactId, {
           payload: payload,
         });
         if (!res || !res.error) {
           if (state.artifact) state.artifact.payload = payload;
           state.dirty = false;
         }
       } else {
         state.dirty = false;
       }
     } catch {
       // best-effort; retry on the next interval while still dirty
       state.saveFailed = true;
     } finally {
       state.saving = false;
       updateStatusBar();
     }
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(persistSnapshot, SNAPSHOT_INTERVAL_MS);
  }

  // ---- Status Bar ----

  function updateStatusBar() {
    updatePageCount(state, state.editor && state.editor.element);
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var saveState = state.saveFailed ? "Save failed"
      : state.saving ? "Saving…"
      : state.dirty ? "Unsaved changes" : "Saved";
    var saveKind = state.saveFailed ? "error"
      : state.saving || state.dirty ? "pending" : "saved";
    var saveIcon = state.saveFailed ? "ph-warning-circle"
      : saveKind === "saved" ? "ph-check-circle" : "ph-circle-notch";
    var language = escapeStatusText(state.language || "en-US");
    // The innerHTML rebuild below destroys any inline aria-live node, so the
    // save-state copy is mirrored into a persistent region that survives it.
    announceSaveStatus(saveState, statusEl.ownerDocument || document, statusEl);
    announceCount(state.wordCount, state.charCount, statusEl.ownerDocument || document, statusEl);
    const wordLabel = wordCountLabel(state.wordCount);
    const charLabel = charCountLabel(state.charCount);
    // Autosave, page-layout and editor ticks call updateStatusBar() after
    // passes that frequently leave every painted value byte-identical. The
    // strip is a pure function of the fields below, so skip teardown/rebuild
    // when nothing it paints changed and the node is still mounted. The key
    // lives on the element so a rebuilt surface cannot reuse it; a cleared
    // strip (childElementCount === 0) forces a rebuild.
    const statusBarKey = JSON.stringify([
        state.wordCount, state.charCount, state.currentPage, state.pageCount || 1,
        language, saveState, saveKind, saveIcon, state.zoom,
    ]);
    if (statusEl._plexiscribeStatusBarKey === statusBarKey && statusEl.childElementCount > 0) return;
    statusEl._plexiscribeStatusBarKey = statusBarKey;
    statusEl.innerHTML =
      '<span data-status="words" role="status" aria-live="off" aria-label="' + wordLabel + '"><i class="ph ph-text-t"></i> ' + state.wordCount + ' words</span>' +
      '<span data-status="chars" role="status" aria-live="off" aria-label="' + charLabel + '"><i class="ph ph-scribble"></i> ' + state.charCount + ' chars</span>' +
      '<span data-status="page"><i class="ph ph-file"></i> Page ' + state.currentPage + ' of ' + (state.pageCount || 1) + '</span>' +
      '<span data-status="language"><i class="ph ph-translate"></i> ' + language + '</span>' +
      '<span data-status="save" class="save-' + saveKind + '" aria-live="polite"><i class="ph ' + saveIcon + '"></i> ' + saveState + '</span>' +
      '<span data-status="zoom"><i class="ph ph-magnifying-glass-plus"></i> ' + state.zoom + '%</span>';
  }

  return {
    persistSnapshot,
    startSnapshotTimer,
    updateStatusBar,
  };
}
