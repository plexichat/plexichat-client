// Extracted verbatim from plexiscript.js (lines 2004-2123)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { setContent as setContentModule, setLanguage as setLanguageModule, setFontSize as setFontSizeModule, setTabSize as setTabSizeModule, setWordWrap as setWordWrapModule } from "../plexiscript/editor.js";
import { projectFromPayload, projectToPayload } from "../plexiscript/project.js";
import { sanitizeCommits } from "../plexiscript/vcs.js";

// Editor settings are read from an artifact `source` payload, which can come
// from a shared or otherwise untrusted artifact. They are written straight
// into `state` and forwarded to the editor (font size even lands in a CSS
// custom property), so accept only ordinary, bounded values rather than raw
// JSON types. Rejecting the prototype keys also keeps theme/language lookups
// from ever resolving inherited Object properties.
var UNSAFE_SETTING_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function safeSettingToken(value) {
  if (typeof value !== "string") return null;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) return null;
  if (UNSAFE_SETTING_KEYS.has(value)) return null;
  return value;
}

function clampSettingNumber(value, min, max) {
  var n = Number(value);
  if (!Number.isFinite(n)) return null;
  n = Math.trunc(n);
  if (n < min) n = min;
  if (n > max) n = max;
  return n;
}

export function createPersist(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const SNAPSHOT_INTERVAL_MS = ctx.SNAPSHOT_INTERVAL_MS;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function updateCursorPosition(...a) { return ctx.updateCursorPosition(...a); }
  function applyTheme(...a) { return ctx.applyTheme(...a); }
  function syncContentBaseline(...a) { return ctx.syncContentBaseline(...a); }
  function currentActiveFile(...a) { return ctx.currentActiveFile(...a); }
  function flushActiveFileContent(...a) { return ctx.flushActiveFileContent(...a); }
  function renderFileTabs(...a) { return ctx.renderFileTabs(...a); }
  function clearFileDirtyFlags(...a) { return ctx.clearFileDirtyFlags(...a); }
  function updateUndoButtons(...a) { return ctx.updateUndoButtons(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }

  // ---- Serialization ----

  function serializeToPayload() {
    // Persist the editor buffer into the active file, then serialize the
    // whole project (files + commit history) inside the legacy `source` JSON
    // so a single artifact payload carries the full multi-file project.
    flushActiveFileContent();
    var project = projectToPayload(state.files, state.activeFileId, state.language);
    var source = JSON.stringify({
      version: 2,
      language: state.language,
      filename: project.filename,
      content: project.content,
      files: project.files,
      active_file_id: state.activeFileId,
      commits: state.commits,
      theme: state.theme,
      tab_size: state.tabSize,
      font_size: state.fontSize,
      word_wrap: state.wordWrap,
    });
    return {
      source: source,
      language: state.language,
      content: project.content,
      filename: project.filename,
    };
  }

  function loadFromPayload(payload) {
    if (!payload || !payload.source) return;
    try {
      var data = typeof payload.source === "string" ? JSON.parse(payload.source) : payload.source;

      // Project state: a multi-file project (files array) or a legacy single
      // file. `active_file_id` records which tab was open when saved.
      if (Array.isArray(data.files) && data.files.length) {
        state.files = projectFromPayload({ files: data.files });
        var preferredId = data.active_file_id;
        var found = state.files.some(function (f) { return f.id === preferredId; });
        state.activeFileId = found ? preferredId : state.files[0].id;
      } else {
        state.files = projectFromPayload({ content: data.content, filename: data.filename });
        state.activeFileId = state.files.length ? state.files[0].id : null;
      }
      state.commits = sanitizeCommits(data.commits);

      var activeFile = currentActiveFile();
      if (activeFile && data.content !== undefined && state.editor) {
        setContentModule(activeFile.content !== undefined ? activeFile.content : data.content);
      } else if (data.content !== undefined && state.editor) {
        setContentModule(data.content);
      }
      syncContentBaseline();
      var safeLanguage = safeSettingToken(data.language);
      var safeTheme = safeSettingToken(data.theme);
      var safeTabSize = clampSettingNumber(data.tab_size, 1, 16);
      var safeFontSize = clampSettingNumber(data.font_size, 8, 72);
      if (safeLanguage) state.language = safeLanguage;
      if (activeFile) state.filename = activeFile.name;
      else if (typeof data.filename === "string") state.filename = data.filename.slice(0, 120);
      if (safeTheme) state.theme = safeTheme;
      if (safeTabSize !== null) state.tabSize = safeTabSize;
      if (safeFontSize !== null) state.fontSize = safeFontSize;
      if (typeof data.word_wrap === "boolean") state.wordWrap = data.word_wrap;

      if (state.editor) {
        setFontSizeModule(state.fontSize);
        setTabSizeModule(state.tabSize);
        setWordWrapModule(state.wordWrap);
        setLanguageModule(state.language);
      }

      applyTheme();
      renderFileTabs();
      updateCursorPosition();
      updateStatusBar();
      updateUndoButtons();

      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
      var themeSelect = $(MODAL_ID + "-theme");
      if (themeSelect) themeSelect.value = state.theme;

      var labelEl = $(MODAL_ID + "-font-label");
      if (labelEl) labelEl.textContent = String(state.fontSize);
    } catch {
      // ignore parse errors
    }
  }

  // ---- Snapshot Persistence ----

  async function persistSnapshot(force) {
    if (state.readOnly || !state.artifactId || state.closed) return;
    // Bounded persistence: skip the full-payload serialize/upload when the
    // buffer hasn't changed since the last flush.
    if (!force && !state.dirty) return;
    var payload = serializeToPayload();
    var summary = state.filename + " - " + state.language;
    try {
      if (typeof window.PlexiAPI !== "undefined" &&
          typeof window.PlexiAPI.updateArtifact === "function") {
        var res = await window.PlexiAPI.updateArtifact(state.artifactId, {
          payload: payload,
          summary: summary,
        });
        if (res && res.error && typeof window.showToast === "function") {
          window.showToast("Save failed: " + (res.error.message || "error"), "error");
        } else {
          state.dirty = false;
          clearFileDirtyFlags();
        }
      } else {
        state.dirty = false;
        clearFileDirtyFlags();
      }
    } catch {
      // best-effort; retry on the next interval while still dirty
    }
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(function () { void persistSnapshot(); }, SNAPSHOT_INTERVAL_MS);
  }

  return {
    serializeToPayload,
    loadFromPayload,
    persistSnapshot,
    startSnapshotTimer,
  };
}
