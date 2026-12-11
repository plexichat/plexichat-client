import { createEditor as createEditorModule, getContent as getContentModule, onHistoryChange as onHistoryChangeModule, onChange as onChangeModule, setTheme as setThemeModule, getCursorPosition as getCursorPositionModule, undo as undoModule, redo as redoModule, canUndo as canUndoModule, canRedo as canRedoModule, applyRemoteOp as applyRemoteOpModule, applyRemoteContent as applyRemoteContentModule, setRemoteCursor as setRemoteCursorModule, clearRemoteCursor as clearRemoteCursorModule, lineChToOffset as lineChToOffsetModule, destroy as destroyEditorModule, REMOTE_CURSOR_CAP } from './plexiscript/editor.js';
import { createIcons } from './plexiscript/icons.js';
import { createMinimap } from './plexiscript/minimap.js';
import { createToolbar } from './plexiscript/toolbar.js';
import { createRunPanel } from './plexiscript/runpanel.js';
import { createProjectFiles } from './plexiscript/project-files.js';
import { createVcsPanel } from './plexiscript/vcs-panel.js';
import { createDebugPanel } from './plexiscript/debug-panel.js';
import { createRepl } from './plexiscript/repl.js';
import { createFindReplace } from './plexiscript/findreplace.js';
import { createQuickOpen } from './plexiscript/quick-open.js';
import { createPersist } from './plexiscript/persist.js';
import { createLifecycle } from './plexiscript/lifecycle.js';
import { createScrollRefresher } from './plexiscript/scroll-refresh.js';
import { diffReplaceOp } from './plexiscript/vcs.js';
// Deep feature factories. These were authored as self-contained modules but
// were never registered in this entry point, leaving their features unreachable
// from the editor. Each factory only closes over __ctx, so registering them here
// (after the core factories) makes them live without changing the extracted
// sections themselves. The DOM-free helpers they build on (split-panes,
// quick-open-rank, recent-files, param-hints, staging, commit-message) are
// imported transitively by these factories.
import { createSplitViewUI } from './plexiscript/split-view-ui.js';
import { createDebugWorkbench } from './plexiscript/debug-workbench.js';
import { createQuickOpenPalette } from './plexiscript/quick-open-palette.js';
import { createIntellisenseUX } from './plexiscript/intellisense-ux.js';
import { createVcsWorkbench } from './plexiscript/vcs-workbench.js';
// Status-bar fields (notably the server-controlled artifact title) are
// interpolated into innerHTML. Escape them with the canonical static helper:
// the writable `window.escapeHtml` bridge can be replaced by a page script or
// DOM-clobbering gadget, which used to turn the title into stored-XSS markup.
import { escapeHtml } from './ui/sanitize.js';
import { syncPresenceBadge } from './plexiscript/presence-badge-live-aria.js';
import { syncStatusBarCounts } from './plexiscript/status-bar-count-aria.js';

/**
 * Plexiscript Code Editor Artifact
 *
 * A full-featured code editor for Plexichat with syntax highlighting,
 * find/replace, multiple themes, language detection, file validation,
 * line numbers, undo/redo, and real-time collaboration via the same
 * WebSocket fabric used by the whiteboard and plexiscribe.
 *
 * Entry points (called by the artifacts pane / G12 create flow):
 *   window.openPlexiscript(artifact)
 *   window.createPlexiscript(scope?)
 */

var PlexiscriptManager = (function () {
  "use strict";

  var MODAL_ID = "plexiscript-modal";
  var SNAPSHOT_INTERVAL_MS = 10000;



  var state = {
    artifact: null,
    artifactId: null,
    editor: null,
    textarea: null,
    gutter: null,
    readOnly: false,
    subscribed: false,
    closed: true,
    snapshotTimer: null,
    peers: new Map(),
    language: "plaintext",
    filename: "untitled.txt",
    theme: "plexidark",
    fontSize: 13,
    tabSize: 4,
    wordWrap: false,
    showLineNumbers: true,
    showMinimap: true,
    currentLine: 1,
    currentCol: 1,
    undoStack: [],
    redoStack: [],
    ignoreInput: false,
    findBarVisible: false,
    findBarEl: null,
    // Bounded persistence: only flush a snapshot when the buffer changed since
    // the last flush (replaces the old unconditional 10s full-payload save).
    dirty: false,
    // Multi-file project state, local version-control commits, and debugger
    // state (breakpoints + step controls over an instrumented sandbox run).
    files: [],
    activeFileId: null,
    commits: [],
    breakpoints: [],
    terminalVisible: false,
    terminalEl: null,
    debugWorker: null,
    debugSAB: null,
    debugState: null,
    debugRunning: false,
    debugSource: null,
    debugDepths: null,
    // Live collaboration: the last content shipped over the fabric (so each
    // local edit emits a minimal single-range op), remote presence, and the
    // throttled cursor broadcast state.
    lastEmittedContent: null,
    remotePeers: new Map(),
    presenceSentAt: 0,
    presenceTimer: null,
    minimapEl: null,
    minimapTimer: null,
    // Active snippet (tab-stop navigation after inserting a completion).
    activeSnippet: null,
    // Split-editor view: secondary pane state.
    splitView: false,
    splitFileId: null,
  };

  var LANGUAGES = {
    python:      { extensions: [".py"],                        mime: "text/x-python" },
    javascript:  { extensions: [".js", ".mjs", ".cjs"],        mime: "text/javascript" },
    typescript:  { extensions: [".ts", ".tsx"],                mime: "text/typescript" },
    json:        { extensions: [".json"],                      mime: "application/json" },
    markdown:    { extensions: [".md", ".mdx"],                mime: "text/markdown" },
    go:          { extensions: [".go"],                        mime: "text/x-go" },
    rust:        { extensions: [".rs"],                        mime: "text/x-rust" },
    sql:         { extensions: [".sql"],                       mime: "text/x-sql" },
    html:        { extensions: [".html", ".htm"],              mime: "text/html" },
    css:         { extensions: [".css", ".scss", ".less"],     mime: "text/css" },
    cpp:         { extensions: [".cpp", ".c", ".h", ".hpp"],   mime: "text/x-c++src" },
    java:        { extensions: [".java"],                      mime: "text/x-java" },
    ruby:        { extensions: [".rb"],                        mime: "text/x-ruby" },
    php:         { extensions: [".php"],                       mime: "text/x-php" },
    bash:        { extensions: [".sh", ".bash"],               mime: "text/x-sh" },
    lua:         { extensions: [".lua"],                       mime: "text/x-lua" },
    swift:       { extensions: [".swift"],                     mime: "text/x-swift" },
    kotlin:      { extensions: [".kt"],                        mime: "text/x-kotlin" },
    scala:       { extensions: [".scala"],                     mime: "text/x-scala" },
    r:           { extensions: [".r"],                         mime: "text/x-r" },
    dart:        { extensions: [".dart"],                      mime: "text/x-dart" },
    yaml:        { extensions: [".yaml", ".yml"],              mime: "text/x-yaml" },
    toml:        { extensions: [".toml"],                      mime: "text/x-toml" },
    xml:         { extensions: [".xml"],                       mime: "text/xml" },
    csv:         { extensions: [".csv"],                       mime: "text/csv" },
    graphql:     { extensions: [".graphql"],                   mime: "text/x-graphql" },
    dockerfile:  { extensions: [".dockerfile"],                mime: "text/x-dockerfile" },
    makefile:    { extensions: [".makefile", "Makefile"],      mime: "text/x-makefile" },
    proto:       { extensions: [".proto"],                     mime: "text/x-protobuf" },
    ini:         { extensions: [".ini", ".cfg", ".conf"],      mime: "text/x-properties" },
    plaintext:   { extensions: [".txt", ".env", ".gitignore", ".editorconfig"], mime: "text/plain" },
  };

  var THEMES = {
    plexidark:      { name: "PlexiDark",      bg: "#0b0f19", fg: "#e6e6e6", accent: "#6366f1" },
    plexilight:     { name: "PlexiLight",     bg: "#f8f9fa", fg: "#1f2937", accent: "#6366f1" },
    dracula:        { name: "Dracula",        bg: "#282a36", fg: "#f8f8f2", accent: "#bd93f9" },
    nord:           { name: "Nord",           bg: "#2e3440", fg: "#d8dee9", accent: "#88c0d0" },
    monokai:        { name: "Monokai",        bg: "#272822", fg: "#f8f8f2", accent: "#a6e22e" },
    githubdark:     { name: "GitHub Dark",    bg: "#0d1117", fg: "#c9d1d9", accent: "#58a6ff" },
    githublight:    { name: "GitHub Light",   bg: "#ffffff", fg: "#24292f", accent: "#0969da" },
    onedark:        { name: "One Dark",       bg: "#282c34", fg: "#abb2bf", accent: "#61afef" },
    onelight:       { name: "One Light",      bg: "#fafafa", fg: "#383a42", accent: "#4078f2" },
    tokyonight:     { name: "Tokyo Night",    bg: "#1a1b26", fg: "#a9b1d6", accent: "#7aa2f7" },
    catppuccin:     { name: "Catppuccin",     bg: "#1e1e2e", fg: "#cdd6f4", accent: "#cba6f7" },
    ayu:            { name: "Ayu",            bg: "#0f1419", fg: "#e6e1cf", accent: "#ff7733" },
    gruvbox:        { name: "Gruvbox",        bg: "#1d2021", fg: "#ebdbb2", accent: "#fabd2f" },
    solarizeddark:  { name: "Solarized Dark", bg: "#002b36", fg: "#839496", accent: "#268bd2" },
    solarizedlight: { name: "Solarized Light",bg: "#fdf6e3", fg: "#586e75", accent: "#268bd2" },
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtmlText(text) {
    return escapeHtml(text);
  }

  function currentUserId() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
  }

  function currentUserName() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return "You";
    return me.username || me.display_name || ("User " + currentUserId());
  }

  function canEdit(artifact) {
    // Prefer the server's authoritative per-artifact projection when present;
    // it is computed by the exact authorization path that enforces edits.
    // Grants are read from OWN properties only so a polluted prototype cannot
    // invent edit rights via inherited `can_edit` / `artifact.edit` keys.
    if (artifact && artifact.my_permissions && typeof artifact.my_permissions === "object") {
      return Object.prototype.hasOwnProperty.call(artifact.my_permissions, "can_edit")
        && artifact.my_permissions.can_edit === true;
    }
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return false; // fail closed: unknown user is never editable
    var myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
    var perms = me.permissions || me.server_permissions || {};
    if (typeof perms === "object"
        && Object.prototype.hasOwnProperty.call(perms, "artifact.edit")
        && perms["artifact.edit"]) return true;
    if (window.AppState && window.AppState.currentServer) {
      var sp = window.AppState.currentServer.permissions;
      if (sp && typeof sp === "object"
          && Object.prototype.hasOwnProperty.call(sp, "artifact.edit")
          && sp["artifact.edit"]) return true;
    }
    return false;
  }

  function resolveScope(scope) {
    if (scope && (scope.conversation_id || scope.server_id || scope.channel_id)) {
      return Object.assign({}, scope);
    }
    var channel = window.AppState && window.AppState.currentChannel;
    var server = window.AppState && window.AppState.currentServer;
    var serverId = server && server.id
      ? server.id
      : channel && channel.server_id;
    var channelType = channel && channel.channel_type;
    var isDM =
      channelType === "dm" ||
      channelType === "group_dm" ||
      channelType === "notes" ||
      !serverId ||
      String(serverId) === "0";
    if (isDM && channel) return { conversation_id: channel.id };
    var out = {};
    if (serverId) out.server_id = serverId;
    if (channel) out.channel_id = channel.id;
    return out;
  }

  function detectLanguage(filename) {
    if (!filename) return "plaintext";
    var lower = filename.toLowerCase();
    for (var lang in LANGUAGES) {
      if (Object.prototype.hasOwnProperty.call(LANGUAGES, lang)) {
        var exts = LANGUAGES[lang].extensions;
        for (var i = 0; i < exts.length; i++) {
          if (lower === exts[i] || lower.endsWith(exts[i])) {
            return lang;
          }
        }
        if (lang === "dockerfile" && (lower === "dockerfile" || lower.endsWith(".dockerfile"))) {
          return lang;
        }
        if (lang === "makefile" && (lower === "makefile" || lower.endsWith(".makefile"))) {
          return lang;
        }
      }
    }
    return "plaintext";
  }

  function updateCursorPosition() {
    if (!state.editor) return;
    var pos = getCursorPositionModule();
    state.currentLine = pos.line;
    state.currentCol = pos.ch;
    updateStatusBar();
    broadcastPresence();
  }

  function createEditor(container) {
    container.classList.add("plexiscript-container");
    container.innerHTML = "";

    // Editor main area + an optional minimap sidebar (a scaled, scrollable
    // silhouette of the document with a draggable viewport indicator).
    var main = document.createElement("div");
    main.className = "plexiscript-editor-main";
    container.appendChild(main);

    var minimap = document.createElement("div");
    minimap.className = "plexiscript-minimap";
    minimap.id = MODAL_ID + "-minimap";
    minimap.style.display = "none";
    container.appendChild(minimap);
    state.minimapEl = minimap;

    var splitPane = document.createElement("div");
    splitPane.className = "plexiscript-split-pane";
    splitPane.id = MODAL_ID + "-split-pane";
    container.appendChild(splitPane);

    var view = createEditorModule(main, {
      language: state.language,
      theme: state.theme,
      fontSize: state.fontSize,
      tabSize: state.tabSize,
      wordWrap: state.wordWrap,
      showLineNumbers: state.showLineNumbers,
      readOnly: state.readOnly,
      content: getContentModule(),
    });
    state.editor = view;

    // Scroll bursts fire far above the paint rate. Each refresh rewrites the
    // status bar (innerHTML) and the minimap viewport (layout reads + style
    // writes), so coalesce both scroll listeners into one animation frame.
    var scheduleEditorScrollRefresh = createScrollRefresher(function () {
      updateCursorPosition();
      updateMinimapViewport();
    });

    onHistoryChangeModule(function () {
      state.dirty = true;
      updateUndoButtons();
    });

    // Local edits (typing/paste) are diffed against the last shipped content
    // and broadcast as minimal single-range ops over the collaboration fabric.
    onChangeModule(function (newContent) {
      onLocalContentChange(newContent);
    });
    syncContentBaseline();

    applyTheme();

    if (view && view.dom) {
      view.dom.classList.add("plexiscript-editor");
      view.dom.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
          e.preventDefault();
          persistSnapshot(true);
          if (typeof window.showToast === "function") {
            window.showToast("File saved", "success");
          }
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "f") {
          e.preventDefault();
          openFindReplace(false);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "h") {
          e.preventDefault();
          openFindReplace(true);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "p") {
          e.preventDefault();
          openQuickOpen();
        }
        // Deep workbench shortcuts (distinct from F5/F9/F10/F11 debug steps and
        // Ctrl+P quick open). These are the UI entry points for the debug
        // workbench and the local VCS workbench.
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && String(e.key).toLowerCase() === "d") {
          e.preventDefault();
          __ctx.debugWorkbench.open();
        }
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && String(e.key).toLowerCase() === "g") {
          e.preventDefault();
          __ctx.vcsWorkbench.open();
        }
        if (e.key === "Escape") {
          closeFindReplace();
        }
      });
      // Capture-phase Tab/Escape handling for active snippet tab-stops (runs
      // before CodeMirror's keymap so Tab does not insert spaces).
      view.dom.addEventListener("keydown", function (e) {
        if (e.key === "Tab" && state.activeSnippet) {
          e.preventDefault();
          e.stopPropagation();
          jumpToNextSnippetStop(e.shiftKey);
        } else if (e.key === "Escape" && state.activeSnippet) {
          state.activeSnippet = null;
        }
      }, true);
      view.dom.addEventListener("keyup", updateCursorPosition);
      view.dom.addEventListener("click", updateCursorPosition);
      view.dom.addEventListener("mousedown", updateCursorPosition);
      view.dom.addEventListener("click", function (e) {
        var gutter = e.target.closest && e.target.closest(".cm-gutters");
        if (!gutter || !view.posAtCoords || !view.lineBlockAtHeight) return;
        var lineBlock = view.lineBlockAtHeight(e.clientY - view.dom.getBoundingClientRect().top);
        if (!lineBlock) return;
        var line = view.state.doc.lineAt(lineBlock.from).number;
        __ctx.toggleBreakpointAtLine(line);
      });
      view.dom.addEventListener("scroll", scheduleEditorScrollRefresh);
    }

    if (view && view.scrollDOM) {
      view.scrollDOM.addEventListener("scroll", scheduleEditorScrollRefresh);
    }
    renderMinimap();
    wireMinimapInteraction();

    return view;
  }

  function applyTheme() {
    var theme = THEMES[state.theme] || THEMES.plexidark;
    var view = state.editor;
    if (!view || !view.dom) return;
    view.dom.style.setProperty("--plexiscript-bg", theme.bg);
    view.dom.style.setProperty("--plexiscript-fg", theme.fg);
    view.dom.style.setProperty("--plexiscript-accent", theme.accent);
    view.dom.style.background = theme.bg;
    view.dom.style.color = theme.fg;
    setThemeModule(state.theme);
  }


  // ---- Undo / Redo ----

  function undo() {
    if (!state.editor || state.readOnly) return;
    undoModule();
    updateCursorPosition();
    updateUndoButtons();
  }

  function redo() {
    if (!state.editor || state.readOnly) return;
    redoModule();
    updateCursorPosition();
    updateUndoButtons();
  }

  function updateUndoButtons() {
    var undoBtn = $(MODAL_ID + "-undo");
    var redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = !canUndoModule() || state.readOnly;
    if (redoBtn) redoBtn.disabled = !canRedoModule() || state.readOnly;
  }

  // ---- Status Bar ----

  function updateStatusBar() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var text = getContentModule();
    var lines = (text || "").split("\n").length;
    var size = new Blob([text || ""]).size;
    var sizeKB = (size / 1024).toFixed(1);
    // Paint the retained status strip through one helper so the cursor,
    // line and size counters keep their status names/live semantics on every
    // rebuild (cursor moves, edits, file switches, reopen -- see
    // status-bar-count-aria.js for the rationale).
    syncStatusBarCounts(statusEl, {
      filename: escapeHtmlText(state.filename),
      language: escapeHtmlText(state.language),
      line: state.currentLine,
      col: state.currentCol,
      lines: lines,
      sizeKB: sizeKB,
    });
  }


  // ---- Open / Create / Close ----

  function openPlexiscript(artifact, opts) {
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Cannot open: missing artifact.", "error");
      }
      return;
    }
    if (artifact.artifact_type && artifact.artifact_type !== "plexiscript") {
      if (typeof window.showToast === "function") {
        window.showToast("That artifact is not a Plexiscript code file.", "info");
      }
      return;
    }

    if (window.__STANDALONE__) {
      renderStandalone(artifact);
      return;
    }

    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.peers = new Map();
    state.undoStack = [];
    state.redoStack = [];
    state.files = [];
    state.activeFileId = null;
    state.commits = [];
    state.breakpoints = [];

    // Detect language from title
    var title = artifact.title || "untitled.txt";
    state.filename = title;
    state.language = detectLanguage(title);

    // Seed a single default file for a brand-new project. loadFromPayload
    // replaces this when the artifact already carries a payload.
    if (!state.files.length) {
      state.files = [{ id: "f1", name: state.filename, content: "" }];
      state.activeFileId = "f1";
    }

    ensureModal(opts);
    if (!$(MODAL_ID)) return;

    var titleEl = document.querySelector("#" + MODAL_ID + " .artifact-panel-title");
    if (titleEl) titleEl.textContent = artifact.title || ("Code #" + artifact.id);

    window.ArtifactPanel.openPanel(MODAL_ID);

    // A throwing send (or a throwing WebSocketManager accessor) must
    // not abort the open (the presence/snapshot timers still start):
    // the capability check stays inside the try, and `subscribed`
    // only flips on a landed subscribe so close does not unsubscribe
    // a subscription that never reached the server.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.subscribeArtifact === "function") {
        window.WebSocketManager.subscribeArtifact(state.artifactId);
        state.subscribed = true;
      }
    } catch (error) {
      console.warn("[Plexiscript] subscribeArtifact failed:", error);
    }

    if (state.presenceTimer) clearInterval(state.presenceTimer);
    state.presenceTimer = setInterval(pruneRemotePeers, 15000);

    if (!state.readOnly) {
      startSnapshotTimer();
    }
  }

  async function createPlexiscript(scope) {
    if (typeof window.PlexiAPI === "undefined" ||
        typeof window.PlexiAPI.createArtifact !== "function") {
      if (typeof window.showToast === "function") {
        window.showToast("Artifact API unavailable.", "error");
      }
      return;
    }

    var target = resolveScope(scope);
    var titled = (currentUserName() || "User") + "'s Code";
    var content = "";
    var source = JSON.stringify({
      version: 1,
      language: "plaintext",
      filename: "untitled.txt",
      content: content,
      theme: "plexidark",
      tab_size: 4,
      font_size: 13,
      word_wrap: false,
    });

    var body = Object.assign({}, target, {
      artifact_type: "plexiscript",
      title: titled,
      summary: "Code file",
      status: "live",
      payload: { source: source, language: "plaintext", content: content },
    });

    var res = await window.PlexiAPI.createArtifact(body);
    if (res && res.error) {
      if (typeof window.showToast === "function") {
        window.showToast("Could not create: " + (res.error.message || "forbidden"), "error");
      }
      return;
    }
    var artifact = res && (res.artifact || res);
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Created but no id returned.", "error");
      }
      return;
    }
    if (typeof window.ArtifactsPane !== "undefined" &&
        typeof window.ArtifactsPane.refresh === "function") {
      window.ArtifactsPane.refresh();
    }
    openPlexiscript(artifact);
  }

  function closePlexiscript() {
    if (state.closed) return;
    if (state.snapshotTimer) {
      clearInterval(state.snapshotTimer);
      state.snapshotTimer = null;
    }

    if (state.presenceTimer) {
      clearInterval(state.presenceTimer);
      state.presenceTimer = null;
    }

    if (state.artifactId && !state.readOnly) {
      persistSnapshot();
    }

    if (state.subscribed && state.artifactId) {
      // A throwing unsubscribe send (or accessor) must not abort
      // teardown: the flag clear below always runs, and the debug
      // worker stop / editor destruction that follows still proceed.
      try {
        if (typeof window.WebSocketManager !== "undefined" &&
            typeof window.WebSocketManager.unsubscribeArtifact === "function") {
          window.WebSocketManager.unsubscribeArtifact(state.artifactId);
        }
      } catch (error) {
        console.warn("[Plexiscript] unsubscribeArtifact failed:", error);
      }
      state.subscribed = false;
    }

    // Stop any in-flight debug run before tearing down the editor.
    if (state.debugWorker) {
      try { state.debugWorker.terminate(); } catch {}
      state.debugWorker = null;
    }
    state.debugSAB = null;
    state.debugState = null;
    state.debugRunning = false;
    closeDebugOverlay();

    state.peers = new Map();
    state.remotePeers = new Map();
    state.lastEmittedContent = null;
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    destroyEditorModule();
    state.editor = null;
    state.gutter = null;
    state.textarea = null;
    state.undoStack = [];
    state.redoStack = [];
    state.files = [];
    state.activeFileId = null;
    state.commits = [];
    state.breakpoints = [];
    state.activeSnippet = null;

    if (typeof window.ArtifactPanel !== "undefined") {
      window.ArtifactPanel.closePanel(MODAL_ID);
    }

    if (state._fallbackOverlay && state._fallbackOverlay.parentNode) {
      state._fallbackOverlay.parentNode.removeChild(state._fallbackOverlay);
    }
    state._fallbackOverlay = null;
    state._fallbackModal = null;
  }

  // ---- Standalone Mode ----

  function renderStandalone(artifact) {
    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.peers = new Map();
    state.undoStack = [];
    state.redoStack = [];
    state.files = [];
    state.activeFileId = null;
    state.commits = [];
    state.breakpoints = [];

    var title = artifact.title || "untitled.txt";
    state.filename = title;
    state.language = detectLanguage(title);

    if (!state.files.length) {
      state.files = [{ id: "f1", name: state.filename, content: "" }];
      state.activeFileId = "f1";
    }

    document.body.innerHTML =
      '<div role="main" style="display:flex;flex-direction:column;height:100vh;height:100dvh;background:#0b0f19;">' +
        buildToolbarHtml() +
        '<div style="flex:1;display:flex;min-height:0;" id="' + MODAL_ID + '-container"></div>' +
        '<div class="plexiscript-statusbar" id="' + MODAL_ID + '-status">' +
          '<span><i class="ph ph-file-code"></i> ' + escapeHtmlText(state.filename) + '</span>' +
        '</div>' +
      '</div>';

    document.title = (artifact.title || "Plexiscript") + " - Plexichat";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    var container = $(MODAL_ID + "-container");
    if (container) {
      createEditor(container);
    }

    if (artifact.payload) loadFromPayload(artifact.payload);

    updateCursorPosition();
    updateStatusBar();
    wireToolbarActions();

    if (!state.readOnly) {
      startSnapshotTimer();
    }

    // A throwing send (or a throwing WebSocketManager accessor) must
    // not abort the open (the presence/snapshot timers still start):
    // the capability check stays inside the try, and `subscribed`
    // only flips on a landed subscribe so close does not unsubscribe
    // a subscription that never reached the server.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.subscribeArtifact === "function") {
        window.WebSocketManager.subscribeArtifact(state.artifactId);
        state.subscribed = true;
      }
    } catch (error) {
      console.warn("[Plexiscript] subscribeArtifact failed:", error);
    }

    if (state.presenceTimer) clearInterval(state.presenceTimer);
    state.presenceTimer = setInterval(pruneRemotePeers, 15000);
  }

  // ---- Remote Operations + live collaboration ----------------------------

  function onLocalContentChange(newContent) {
    __ctx.markActiveFileDirty(true);
    if (state.readOnly || state.closed || !state.artifactId) {
      state.lastEmittedContent = newContent;
      return;
    }
    var prev = state.lastEmittedContent == null ? "" : state.lastEmittedContent;
    state.lastEmittedContent = newContent;
    scheduleMinimapRefresh();
    var op = diffReplaceOp(prev, newContent);
    if (!op) return;
    adjustActiveSnippet(op);
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "edit", {
        type: "replace",
        index: op.index,
        length: op.length,
        text: op.text,
      });
    }
  }

  function broadcastPresence(force) {
    if (state.readOnly || state.closed || !state.artifactId) return;
    if (typeof window.WebSocketManager === "undefined" ||
        typeof window.WebSocketManager.sendArtifactOp !== "function") return;
    var now = Date.now();
    if (!force && now - state.presenceSentAt < 500) return;
    state.presenceSentAt = now;
    var pos = getCursorPositionModule();
    window.WebSocketManager.sendArtifactOp(state.artifactId, "presence", {
      cursor: { line: pos.line, ch: pos.ch },
      name: currentUserName(),
    });
  }

  function pruneRemotePeers() {
    var cutoff = Date.now() - 15000;
    var changed = false;
    state.remotePeers.forEach(function (p, id) {
      if (p.ts < cutoff) {
        state.remotePeers.delete(id);
        clearRemoteCursorModule(id);
        changed = true;
      }
    });
    if (changed) renderPresenceBadge();
  }

  function renderPresenceBadge() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var badge = statusEl.querySelector(".presence-badge");
    var count = state.remotePeers.size;
    if (!count) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "presence-badge";
      statusEl.appendChild(badge);
    }
    var names = [];
    state.remotePeers.forEach(function (p) { names.push(p.name); });
    syncPresenceBadge(badge, count, names);
  }

  function flashRemoteEditBadge() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var existing = statusEl.querySelector(".remote-active");
    if (!existing) {
      var badge = document.createElement("span");
      badge.className = "remote-active";
      badge.style.color = "#29d99b";
      badge.style.fontSize = "11px";
      badge.textContent = "Remote edit…";
      statusEl.appendChild(badge);
      setTimeout(function () {
        if (badge.parentNode) badge.parentNode.removeChild(badge);
      }, 2000);
    }
  }

  function handleRemoteOp(artifactId, actorId, op) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!state.editor || !op || typeof op.op_type !== "string") return;
    // Ack protocol defense-in-depth: an op carrying THIS tab's WS client_id
    // is our own edit echoed back - never re-apply it. Ops from OTHER tabs of
    // the same user carry that tab's client_id and must fall through so
    // multi-tab edits converge (mirrors ArtifactEditor.handleRemoteOp).
    var wsClientId = window.WebSocketManager && window.WebSocketManager.clientId;
    if (
      op.client_id != null &&
      wsClientId &&
      String(op.client_id) === String(wsClientId)
    ) {
      return;
    }

    if (op.op_type === "edit") {
      applyRemoteOpModule({
        type: op.type,
        index: op.index,
        length: op.length,
        text: op.text,
        content: op.content,
      });
      syncContentBaseline();
      updateCursorPosition();
      updateUndoButtons();
      flashRemoteEditBadge();
    } else if (op.op_type === "presence") {
      // Presence is keyed by actor identity, not connection: ignore our own
      // user's presence echoes (including those relayed from other tabs).
      if (String(actorId) === currentUserId()) return;
      if (op.cursor && op.cursor.line != null) {
        var pos = lineChToOffsetModule(op.cursor.line, op.cursor.ch);
        var peerId = String(actorId);
        var peerName = String(op.name || "User").slice(0, 40);
        // Presence arrives over the gateway with an arbitrary actor id. Keep
        // the peer set bounded: a flood of unique ids used to grow this map
        // (and the editor's cursor map) without limit. Evict the stalest peer
        // before inserting a new one at the cap, and clear its cursor too so
        // no decoration is left behind for a peer we dropped.
        while (state.remotePeers.size >= REMOTE_CURSOR_CAP && !state.remotePeers.has(peerId)) {
          var stalestId = null;
          var stalestTs = Infinity;
          state.remotePeers.forEach(function (p, id) {
            if (p.ts < stalestTs) { stalestTs = p.ts; stalestId = id; }
          });
          if (stalestId === null) break;
          state.remotePeers.delete(stalestId);
          clearRemoteCursorModule(stalestId);
        }
        state.remotePeers.set(peerId, { name: peerName, ts: Date.now() });
        setRemoteCursorModule(peerId, peerName, pos);
        renderPresenceBadge();
      }
    }
  }

  function handleRemoteSync(artifactIdOrContent, snapshot) {
    if (state.closed) return;
    var fullContent = null;
    if (snapshot && snapshot.payload) {
      fullContent = snapshot.payload.content || '';
    } else if (snapshot && snapshot.source) {
       try { var data = typeof snapshot.source === 'string' ? JSON.parse(snapshot.source) : snapshot.source; fullContent = data.content || ''; } catch { fullContent = ''; }
    } else if (typeof artifactIdOrContent === 'string') {
      fullContent = artifactIdOrContent;
      if (snapshot && snapshot.id) {
        if (String(snapshot.id) !== String(state.artifactId)) return;
      }
    }
    if (fullContent === null) return;

    if (!state.editor) return;

    applyRemoteContentModule(fullContent);
    syncContentBaseline();

    updateCursorPosition();
    updateStatusBar();
    updateUndoButtons();
  }

  // ---- Extracted-section wiring (W3-RFB refactor) -------------------------
  // __ctx is fully populated before any extracted factory runs; the
  // factories only close over it, so cross-section calls stay order-safe.
  var __ctx = {};
  Object.assign(__ctx, {
    MODAL_ID,
    SNAPSHOT_INTERVAL_MS,
    state,
    LANGUAGES,
    THEMES,
    $,
    escapeHtmlText,
    detectLanguage,
    updateCursorPosition,
    createEditor,
    applyTheme,
    undo,
    redo,
    updateUndoButtons,
    updateStatusBar,
    closePlexiscript,
    onLocalContentChange,
    // Late-bound editor accessors consumed by the IntelliSense UX factory.
    getContent: getContentModule,
    getCursorPosition: getCursorPositionModule,
  });

  Object.assign(__ctx, createIcons(__ctx));
  Object.assign(__ctx, createMinimap(__ctx));
  Object.assign(__ctx, createToolbar(__ctx));
  Object.assign(__ctx, createRunPanel(__ctx));
  Object.assign(__ctx, createProjectFiles(__ctx));
  Object.assign(__ctx, createQuickOpen(__ctx));
  Object.assign(__ctx, createVcsPanel(__ctx));
  Object.assign(__ctx, createDebugPanel(__ctx));
  Object.assign(__ctx, createRepl(__ctx));
  Object.assign(__ctx, createFindReplace(__ctx));
  Object.assign(__ctx, createPersist(__ctx));
  Object.assign(__ctx, createLifecycle(__ctx));

  // ---- Deep feature factories ---------------------------------------------
  // Register each factory under its own key (their `open`/`close`/`render`
  // methods would otherwise clobber one another when flattened into __ctx),
  // then bridge the shared entry points the rest of the editor already calls.
  var splitViewUI = createSplitViewUI(__ctx);
  var debugWorkbench = createDebugWorkbench(__ctx);
  var quickOpenPalette = createQuickOpenPalette(__ctx);
  var intellisenseUX = createIntellisenseUX(__ctx);
  var vcsWorkbench = createVcsWorkbench(__ctx);

  __ctx.splitViewUI = splitViewUI;
  __ctx.debugWorkbench = debugWorkbench;
  __ctx.quickOpenPalette = quickOpenPalette;
  __ctx.intellisenseUX = intellisenseUX;
  __ctx.vcsWorkbench = vcsWorkbench;

  // Split editor: the existing "-split-view" toolbar button calls the
  // `toggleSplitView` delegate, which now drives the richer two-pane UI.
  __ctx.toggleSplitView = function (...a) { return splitViewUI.toggleSplit(...a); };
  __ctx.renderSplitView = function (...a) { return splitViewUI.updateSplitButton(...a); };

  // Quick Open: the recency-aware palette supersedes the older basic palette so
  // there is a single Quick Open feature behind Ctrl+P and the toolbar button.
  __ctx.openQuickOpen = function (...a) { return quickOpenPalette.open(...a); };
  __ctx.closeQuickOpen = function (...a) { return quickOpenPalette.close(...a); };

  // IntelliSense UX: route the existing Ctrl+Space / signature triggers to the
  // richer completion+documentation layer (the older runpanel implementation
  // stays registered but is no longer the active completion UI).
  __ctx.showCompletions = function (...a) { return intellisenseUX.showCompletions(...a); };
  __ctx.showSignatureHelp = function (...a) { return intellisenseUX.showSignatureHelp(...a); };

  // Introspectable registry used by the registration test and by callers that
  // want a feature handle without reaching into the private __ctx bag.
  __ctx.deepFeatures = {
    splitView: splitViewUI,
    debugWorkbench: debugWorkbench,
    quickOpenPalette: quickOpenPalette,
    intellisenseUX: intellisenseUX,
    vcsWorkbench: vcsWorkbench,
  };

  // Hoisted delegates so the rest of this module and its public API can
  // keep referencing extracted sections by their original names.
  function adjustActiveSnippet(...a) { return __ctx.adjustActiveSnippet(...a); }
  function buildToolbarHtml(...a) { return __ctx.buildToolbarHtml(...a); }
  function closeDebugOverlay(...a) { return __ctx.closeDebugOverlay(...a); }
  function closeFindReplace(...a) { return __ctx.closeFindReplace(...a); }
  function jumpToNextSnippetStop(...a) { return __ctx.jumpToNextSnippetStop(...a); }
  function loadFromPayload(...a) { return __ctx.loadFromPayload(...a); }
  function openFindReplace(...a) { return __ctx.openFindReplace(...a); }
  function openQuickOpen(...a) { return __ctx.openQuickOpen(...a); }
  function markActiveFileDirty(...a) { return __ctx.markActiveFileDirty(...a); }
  function toggleBreakpointAtLine(...a) { return __ctx.toggleBreakpointAtLine(...a); }
  function toggleSplitView(...a) { return __ctx.toggleSplitView(...a); }
  function renderSplitView(...a) { return __ctx.renderSplitView(...a); }
  function switchActiveFile(...a) { return __ctx.switchActiveFile(...a); }
  function persistSnapshot(...a) { return __ctx.persistSnapshot(...a); }
  function renderMinimap(...a) { return __ctx.renderMinimap(...a); }
  function scheduleMinimapRefresh(...a) { return __ctx.scheduleMinimapRefresh(...a); }
  function startSnapshotTimer(...a) { return __ctx.startSnapshotTimer(...a); }
  function syncContentBaseline(...a) { return __ctx.syncContentBaseline(...a); }
  function updateMinimapViewport(...a) { return __ctx.updateMinimapViewport(...a); }
  function wireMinimapInteraction(...a) { return __ctx.wireMinimapInteraction(...a); }
  function wireToolbarActions(...a) { return __ctx.wireToolbarActions(...a); }
  function ensureModal(...a) { return __ctx.ensureModal(...a); }
  // ---- Init ----

  function init() {
    window.openPlexiscript = openPlexiscript;
    window.createPlexiscript = createPlexiscript;
    if (!window.PlexiscriptManager) window.PlexiscriptManager = PlexiscriptManager;

    if (window.__STANDALONE__ && window.__ARTIFACT_DATA__) {
      openPlexiscript(window.__ARTIFACT_DATA__);
    }
  }

  return {
    init: init,
    open: openPlexiscript,
    create: createPlexiscript,
    close: closePlexiscript,
    handleRemoteOp: handleRemoteOp,
    handleRemoteSync: handleRemoteSync,

    // Deep PlexiScript feature entry points. Each is registered in __ctx above
    // and reachable from the editor via a toolbar hook or keyboard shortcut.
    getContext: function () { return __ctx; },
    openDebugWorkbench: function (...a) { return debugWorkbench.open(...a); },
    closeDebugWorkbench: function (...a) { return debugWorkbench.close(...a); },
    openVcsWorkbench: function (...a) { return vcsWorkbench.open(...a); },
    closeVcsWorkbench: function (...a) { return vcsWorkbench.close(...a); },
    openQuickOpenPalette: function (...a) { return quickOpenPalette.open(...a); },
    toggleSplitView: function (...a) { return splitViewUI.toggleSplit(...a); },
    showIntellisenseCompletions: function (...a) { return intellisenseUX.showCompletions(...a); },
  };
})();

window.PlexiscriptManager = PlexiscriptManager;

export { PlexiscriptManager };
