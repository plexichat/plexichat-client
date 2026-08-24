// Extracted verbatim from plexiscribe.js (lines 683-741)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { serializeToPlexiscribe } from "../plexiscribe/document.js";

export function createPersistUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const SNAPSHOT_INTERVAL_MS = ctx.SNAPSHOT_INTERVAL_MS;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function ensureOtClient(...a) { return ctx.ensureOtClient(...a); }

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
     }
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(persistSnapshot, SNAPSHOT_INTERVAL_MS);
  }

  // ---- Status Bar ----

  function updateStatusBar() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    statusEl.innerHTML =
      '<span><i class="ph ph-text-t"></i> ' + state.wordCount + ' words</span>' +
      '<span><i class="ph ph-scribble"></i> ' + state.charCount + ' chars</span>' +
      '<span><i class="ph ph-file"></i> Page ' + state.currentPage + '</span>' +
      '<span><i class="ph ph-magnifying-glass-plus"></i> ' + state.zoom + '%</span>';
  }

  return {
    persistSnapshot,
    startSnapshotTimer,
    updateStatusBar,
  };
}
