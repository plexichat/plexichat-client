// Extracted verbatim from plexiscript.js (lines 488-679)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, setLanguage as setLanguageModule, setFontSize as setFontSizeModule, setWordWrap as setWordWrapModule, setLineNumbers as setLineNumbersModule } from "../plexiscript/editor.js";
import { setTogglePressed } from "../plexiscript/toggle-aria.js";
import { openSafePrintWindow } from "../ui/safe-popup.js";
import { createTerminalFilterDebouncer } from "./terminal-filter-debounce.js";

export function createToolbar(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  const LANGUAGES = ctx.LANGUAGES;
  const THEMES = ctx.THEMES;
  function $(...a) { return ctx.$(...a); }
  function escapeHtmlText(...a) { return ctx.escapeHtmlText(...a); }
  function applyTheme(...a) { return ctx.applyTheme(...a); }
  function toggleMinimap(...a) { return ctx.toggleMinimap(...a); }
  function toggleTerminal(...a) { return ctx.toggleTerminal(...a); }
  function clearTerminal(...a) { return ctx.clearTerminal(...a); }
  function setTerminalFilter(...a) { return ctx.setTerminalFilter(...a); }
  function runCode(...a) { return ctx.runCode(...a); }
  function downloadFile(...a) { return ctx.downloadFile(...a); }
  function showCompletions(...a) { return ctx.showCompletions(...a); }
  function renderFileTabs(...a) { return ctx.renderFileTabs(...a); }
  function addNewFile(...a) { return ctx.addNewFile(...a); }
  function openQuickOpen(...a) { return ctx.openQuickOpen(...a); }
  function toggleSplitView(...a) { return ctx.toggleSplitView(...a); }
  function openFileFromDiskAction(...a) { return ctx.openFileFromDiskAction(...a); }
  function saveToStash(...a) { return ctx.saveToStash(...a); }
  function openFromStash(...a) { return ctx.openFromStash(...a); }
  function openCommitPanel(...a) { return ctx.openCommitPanel(...a); }
  function toggleBreakpointAtCursor(...a) { return ctx.toggleBreakpointAtCursor(...a); }
  function stepIntoDebug(...a) { return ctx.stepIntoDebug(...a); }
  function stepOverDebug(...a) { return ctx.stepOverDebug(...a); }
  function stepOutDebug(...a) { return ctx.stepOutDebug(...a); }
  function resumeDebug(...a) { return ctx.resumeDebug(...a); }
  function renderBreakpointMarks(...a) { return ctx.renderBreakpointMarks(...a); }
  function runDebug(...a) { return ctx.runDebug(...a); }
  function onTerminalInputKeydown(...a) { return ctx.onTerminalInputKeydown(...a); }
  function openFindReplace(...a) { return ctx.openFindReplace(...a); }
  function undo(...a) { return ctx.undo(...a); }
  function redo(...a) { return ctx.redo(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }

  function buildToolbarHtml() {
    var langOptions = [];
    for (var lang in LANGUAGES) {
      if (Object.prototype.hasOwnProperty.call(LANGUAGES, lang)) {
        langOptions.push(
          '<option value="' + lang + '"' + (lang === state.language ? " selected" : "") + ">" + lang.charAt(0).toUpperCase() + lang.slice(1) + "</option>"
        );
      }
    }
    var themeOptions = [];
    for (var t in THEMES) {
      if (Object.prototype.hasOwnProperty.call(THEMES, t)) {
        themeOptions.push(
          '<option value="' + t + '"' + (t === state.theme ? " selected" : "") + ">" + THEMES[t].name + "</option>"
        );
      }
    }

    return (
      '<div class="plexiscript-toolbar" id="' + MODAL_ID + '-toolbar" role="toolbar" aria-label="Editor toolbar">' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-undo" title="Undo (Ctrl+Z)" aria-label="Undo (Ctrl+Z)"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo (Ctrl+Shift+Z)"><i class="ph ph-arrow-clockwise"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<select class="plexiscript-tb-select" id="' + MODAL_ID + '-language" title="Language" aria-label="Language">' + langOptions.join("") + '</select>' +
          '<select class="plexiscript-tb-select" id="' + MODAL_ID + '-theme" title="Theme" aria-label="Theme">' + themeOptions.join("") + '</select>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-save" title="Save (Ctrl+S)" aria-label="Save (Ctrl+S)"><i class="ph ph-floppy-disk"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-download" title="Download" aria-label="Download"><i class="ph ph-download-simple"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-print" title="Print" aria-label="Print"><i class="ph ph-printer"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-toggle-lines" title="Line Numbers" aria-label="Line Numbers" aria-pressed="false"><i class="ph ph-number-square-eight"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-toggle-wrap" title="Word Wrap" aria-label="Word Wrap" aria-pressed="false"><i class="ph ph-text-aa"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-toggle-minimap" title="Minimap" aria-label="Minimap" aria-pressed="false"><i class="ph ph-map-trifold"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-split-view" title="Split editor" aria-label="Split editor" aria-pressed="false"><i class="ph ph-columns"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-find" title="Find (Ctrl+F)" aria-label="Find (Ctrl+F)" aria-controls="' + MODAL_ID + '-findbar" aria-expanded="false"><i class="ph ph-magnifying-glass"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-replace" title="Replace (Ctrl+H)" aria-label="Replace (Ctrl+H)" aria-controls="' + MODAL_ID + '-findbar" aria-expanded="false"><i class="ph ph-arrows-left-right"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-run" title="Run (sandboxed)" aria-label="Run (sandboxed)"><i class="ph ph-play"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-debug" title="Debug with breakpoints" aria-label="Debug with breakpoints"><i class="ph ph-bug"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-breakpoint" title="Toggle breakpoint (F9)" aria-label="Toggle breakpoint (F9)"><i class="ph ph-circle-dashed"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-terminal-toggle" title="Toggle terminal" aria-label="Toggle terminal" aria-controls="' + MODAL_ID + '-terminal" aria-expanded="false"><i class="ph ph-terminal"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-new-file" title="New file" aria-label="New file"><i class="ph ph-file-plus"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-quick-open" title="Quick open (Ctrl+P)" aria-label="Quick open (Ctrl+P)"><i class="ph ph-magnifying-glass"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-open-file" title="Open file from disk" aria-label="Open file from disk"><i class="ph ph-folder-open"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-open-stash" title="Open file from PlexiStash" aria-label="Open file from PlexiStash"><i class="ph ph-archive"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-save-stash" title="Save to PlexiStash" aria-label="Save to PlexiStash"><i class="ph ph-cloud-arrow-up"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-commit" title="Commit (local version control)" aria-label="Commit (local version control)"><i class="ph ph-git-commit"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-font-minus" title="Decrease font size" aria-label="Decrease font size"><i class="ph ph-minus"></i></button>' +
          '<span class="plexiscript-tb-label" id="' + MODAL_ID + '-font-label">' + state.fontSize + '</span>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-font-plus" title="Increase font size" aria-label="Increase font size"><i class="ph ph-plus"></i></button>' +
        '</div>' +
      '</div>'
    );
  }

  function wireToolbarActions() {
    $(MODAL_ID + "-undo").addEventListener("click", undo);
    $(MODAL_ID + "-redo").addEventListener("click", redo);

    $(MODAL_ID + "-language").addEventListener("change", function () {
      state.language = this.value;
      if (state.editor) {
        setLanguageModule(state.language);
        updateStatusBar();
      }
    });

    $(MODAL_ID + "-theme").addEventListener("change", function () {
      state.theme = this.value;
      applyTheme();
    });

    $(MODAL_ID + "-save").addEventListener("click", function () {
      persistSnapshot();
      if (typeof window.showToast === "function") {
        window.showToast("File saved", "success");
      }
    });

    $(MODAL_ID + "-download").addEventListener("click", downloadFile);

    $(MODAL_ID + "-print").addEventListener("click", function () {
      if (!state.editor) return;
      var content = getContentModule();
      var win = openSafePrintWindow();
      if (!win) return;
      win.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + escapeHtmlText(state.filename || "Code") + "</title>");
      // Coerce cloud-synced fontSize to a finite number before CSS interpolation (mirror plexiscribe JSON-stringify safety); reject style-breaking payloads.
      var safeFontSize = Number(state.fontSize);
      if (!Number.isFinite(safeFontSize)) safeFontSize = 13;
      safeFontSize = Math.max(8, Math.min(40, Math.round(safeFontSize)));
      win.document.write("<style>body{font-family:'Fira Code',Consolas,monospace;font-size:" + safeFontSize + "px;line-height:1.5;padding:20px;white-space:pre-wrap}pre{background:#1e1e2e;color:#d4d4d4;padding:16px;border-radius:6px;overflow-x:auto}@media print{body{color:#000;background:#fff}}</style>");
      win.document.write("</head><body><main><pre>" + escapeHtmlText(content) + "</pre></main></body></html>");
      win.document.close();
      win.focus();
      win.print();
    });

    $(MODAL_ID + "-toggle-lines").addEventListener("click", function () {
      state.showLineNumbers = !state.showLineNumbers;
      this.classList.toggle("active", state.showLineNumbers);
      setTogglePressed(this, state.showLineNumbers);
      if (state.editor) {
        setLineNumbersModule(state.showLineNumbers);
      }
    });
    var linesBtn = $(MODAL_ID + "-toggle-lines");
    linesBtn.classList.toggle("active", state.showLineNumbers);
    setTogglePressed(linesBtn, state.showLineNumbers);

    $(MODAL_ID + "-toggle-wrap").addEventListener("click", function () {
      state.wordWrap = !state.wordWrap;
      this.classList.toggle("active", state.wordWrap);
      setTogglePressed(this, state.wordWrap);
      if (state.editor) {
        setWordWrapModule(state.wordWrap);
      }
    });
    var wrapBtn = $(MODAL_ID + "-toggle-wrap");
    wrapBtn.classList.toggle("active", state.wordWrap);
    setTogglePressed(wrapBtn, state.wordWrap);

    $(MODAL_ID + "-toggle-minimap").addEventListener("click", function () {
      toggleMinimap();
    });
    var minimapBtn = $(MODAL_ID + "-toggle-minimap");
    minimapBtn.classList.toggle("active", state.showMinimap);
    setTogglePressed(minimapBtn, state.showMinimap);

    $(MODAL_ID + "-find").addEventListener("click", function () {
      openFindReplace(false);
    });

    $(MODAL_ID + "-replace").addEventListener("click", function () {
      openFindReplace(true);
    });

    $(MODAL_ID + "-run").addEventListener("click", runCode);
    $(MODAL_ID + "-terminal-toggle").addEventListener("click", toggleTerminal);
    var clearTerminalBtn = $(MODAL_ID + "-terminal-clear");
    if (clearTerminalBtn) clearTerminalBtn.addEventListener("click", clearTerminal);
    var filterLevel = $(MODAL_ID + "-terminal-filter-level");
    if (filterLevel) filterLevel.addEventListener("change", function () { setTerminalFilter({ level: this.value }); });
    var filterQuery = $(MODAL_ID + "-terminal-filter-query");
    if (filterQuery) {
        // rerenderTerminal() re-filters and repaints every output line, so a
        // burst of query keystrokes is coalesced into one latest-value call.
        const filterDebouncer = createTerminalFilterDebouncer((query) => setTerminalFilter({ query }));
        filterQuery.addEventListener("input", function () { filterDebouncer.schedule(this.value); });
    }

    $(MODAL_ID + "-font-minus").addEventListener("click", function () {
      state.fontSize = Math.max(8, state.fontSize - 1);
      if (state.editor) setFontSizeModule(state.fontSize);
      $(MODAL_ID + "-font-label").textContent = String(state.fontSize);
    });

    $(MODAL_ID + "-font-plus").addEventListener("click", function () {
      state.fontSize = Math.min(40, state.fontSize + 1);
      if (state.editor) setFontSizeModule(state.fontSize);
      $(MODAL_ID + "-font-label").textContent = String(state.fontSize);
    });

    // IntelliSense: Ctrl+Space shows completions for the current language.
    var view = state.editor && state.editor.dom ? state.editor.dom : null;
    if (view) {
      view.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === " ") {
          e.preventDefault();
          showCompletions();
        }
        if (e.key === "F9") {
          e.preventDefault();
          toggleBreakpointAtCursor();
        }
        if (e.key === "F5") { e.preventDefault(); resumeDebug(); }
        if (e.key === "F10") { e.preventDefault(); stepOverDebug(); }
        if (e.key === "F11") { e.preventDefault(); if (e.shiftKey) stepOutDebug(); else stepIntoDebug(); }
      });
    }

    // Multi-file project + local version control + debugger.
    var newFileBtn = $(MODAL_ID + "-new-file");
    if (newFileBtn) newFileBtn.addEventListener("click", addNewFile);
    var quickOpenBtn = $(MODAL_ID + "-quick-open");
    if (quickOpenBtn) quickOpenBtn.addEventListener("click", openQuickOpen);
    var splitBtn = $(MODAL_ID + "-split-view");
    if (splitBtn) splitBtn.addEventListener("click", toggleSplitView);
    var openFileBtn = $(MODAL_ID + "-open-file");
    if (openFileBtn) openFileBtn.addEventListener("click", openFileFromDiskAction);
    var openStashBtn = $(MODAL_ID + "-open-stash");
    if (openStashBtn) openStashBtn.addEventListener("click", openFromStash);
    var saveStashBtn = $(MODAL_ID + "-save-stash");
    if (saveStashBtn) saveStashBtn.addEventListener("click", saveToStash);
    var commitBtn = $(MODAL_ID + "-commit");
    if (commitBtn) commitBtn.addEventListener("click", openCommitPanel);
    var debugBtn = $(MODAL_ID + "-debug");
    if (debugBtn) debugBtn.addEventListener("click", runDebug);
    var breakpointBtn = $(MODAL_ID + "-breakpoint");
    if (breakpointBtn) breakpointBtn.addEventListener("click", toggleBreakpointAtCursor);
    var termInput = $(MODAL_ID + "-terminal-input");
    if (termInput) termInput.addEventListener("keydown", onTerminalInputKeydown);

    // Render the file tabs and restore any prior project/commit state.
    renderFileTabs();
    renderBreakpointMarks();
  }


  return {
    buildToolbarHtml,
    wireToolbarActions,
  };
}
