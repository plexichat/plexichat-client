// Extracted verbatim from plexiscript.js (lines 1731-1962)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { getContent as getContentModule, setContent as setContentModule, hasSelection as hasSelectionModule, replaceSelection as replaceSelectionModule, focus as focusModule, getView as getViewModule } from "../plexiscript/editor.js";
import { sanitizePath } from "../plexiscript/security.js";

import { setFindReplaceExpanded } from "../plexiscript/find-expanded-aria.js";

/**
 * Build a browser-safe download filename from an untrusted file name.
 *
 * `state.filename` originates from the artifact title, which can come from a
 * shared/untrusted artifact. A raw value such as `../../etc/passwd` used to be
 * assigned straight to `a.download`; route the base name through the shared
 * path sanitizer so directory/traversal segments, reserved characters, NUL
 * bytes and over-long names cannot leak into the suggested filename. The
 * extension comes from a fixed language map and is additionally restricted to
 * alphanumerics. Kept DOM-free so the rule can be unit tested in isolation.
 */
export function buildSafeDownloadFilename(filename, extension) {
  // Sanitize the whole name first: stripping the extension with a regex on the
  // raw value would let `[^.]` swallow path separators (`../../etc/passwd`).
  // sanitizePath reduces any name to a safe basename (and falls back to
  // 'untitled.txt' for empty/traversal-only input), so removing the extension
  // afterwards can only affect a single, harmless name component.
  var base = sanitizePath(filename).replace(/\.[^.]+$/, '');
  // sanitizePath returns '' for empty/non-string input (it only substitutes
  // 'untitled.txt' after its resolution pass), so supply a usable basename.
  if (!base) base = 'untitled';
  var ext = String(extension == null ? '' : extension).replace(/[^A-Za-z0-9]/g, '');
  return base + (ext ? '.' + ext : '');
}

export function createFindReplace(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function updateCursorPosition(...a) { return ctx.updateCursorPosition(...a); }
  function onLocalContentChange(...a) { return ctx.onLocalContentChange(...a); }

  // The Find / Replace toolbar buttons are sibling disclosure triggers for
  // the same find bar. Unlike the terminal toggle, they carried no
  // aria-expanded at all. Paint it from the same open/close paths that toggle
  // the region so the announced state cannot drift even after a toolbar
  // re-render resets the markup to its collapsed default.
  function syncFindReplaceTriggers(open) {
    var controlsId = MODAL_ID + "-findbar";
    setFindReplaceExpanded($(MODAL_ID + "-find"), open, controlsId);
    setFindReplaceExpanded($(MODAL_ID + "-replace"), open, controlsId);
  }

  // ---- Find & Replace ----

  function openFindReplace(replaceMode) {
    if (state.findBarVisible) {
      closeFindReplace();
      return;
    }
    state.findBarVisible = true;
    var view = state.editor;
    var container = view && view.dom ? view.dom.parentNode : null;
    if (!container) return;

    if (!state.findBarEl) {
      state.findBarEl = document.createElement("div");
      state.findBarEl.className = "plexiscript-findbar";
      state.findBarEl.id = MODAL_ID + "-findbar";
      var html =
        '<input type="text" class="plexiscript-find-input" id="' + MODAL_ID + '-find-input" placeholder="Find..." aria-label="Find" />' +
        '<span class="find-count" id="' + MODAL_ID + '-find-count" role="status" aria-label="0 matches">0</span>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-prev" title="Previous" aria-label="Previous"><i class="ph ph-arrow-up"></i></button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-next" title="Next" aria-label="Next"><i class="ph ph-arrow-down"></i></button>' +
        '<input type="text" class="plexiscript-find-input" id="' + MODAL_ID + '-replace-input" placeholder="Replace..." aria-label="Replace with" />' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-replace" title="Replace" aria-label="Replace">R</button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-replace-all" title="Replace All" aria-label="Replace All">All</button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-close" title="Close" aria-label="Close"><i class="ph ph-x"></i></button>';
      state.findBarEl.innerHTML = html;
    }

    if (replaceMode) {
      var repInput = $(MODAL_ID + "-replace-input");
      if (repInput) repInput.style.display = "";
      var repBtn = $(MODAL_ID + "-find-replace");
      if (repBtn) repBtn.style.display = "";
      var repAllBtn = $(MODAL_ID + "-find-replace-all");
      if (repAllBtn) repAllBtn.style.display = "";
    } else {
      var repInput2 = $(MODAL_ID + "-replace-input");
      if (repInput2) repInput2.style.display = "none";
      var repBtn2 = $(MODAL_ID + "-find-replace");
      if (repBtn2) repBtn2.style.display = "none";
      var repAllBtn2 = $(MODAL_ID + "-find-replace-all");
      if (repAllBtn2) repAllBtn2.style.display = "none";
    }

    if (!state.findBarEl.parentNode) {
      var wrap = container.parentNode;
      wrap.insertBefore(state.findBarEl, container);
    }
    state.findBarEl.classList.remove("hidden");
    syncFindReplaceTriggers(true);
    setTimeout(function () {
      var input = $(MODAL_ID + "-find-input");
      if (input) input.focus();
    }, 50);

    wireFindBar();
  }

  function closeFindReplace() {
    if (state.findBarEl && state.findBarEl.parentNode) {
      state.findBarEl.classList.add("hidden");
    }
    state.findBarVisible = false;
    syncFindReplaceTriggers(false);
    if (state.editor) focusModule();
  }

  var findCurrentMatch = 0;
  var findMatches = [];

  // The find-count span is created once and reused for every search, so a
  // screen reader's view of it must be rewritten on every update -- not just
  // painted into the initial markup. Its visible glyphs are a bare numeral,
  // which names nothing on its own; role="status" plus a synced aria-label
  // make the retained counter announce as "N matches". Every write path below
  // goes through this helper so the text and the name can never drift apart.
  function setFindCount(count) {
    var countEl = $(MODAL_ID + "-find-count");
    if (!countEl) return;
    var n = Math.max(0, Number(count) || 0);
    countEl.textContent = String(n);
    countEl.setAttribute("aria-label", n + " match" + (n === 1 ? "" : "es"));
  }

  function wireFindBar() {
    var input = $(MODAL_ID + "-find-input");
    var prevBtn = $(MODAL_ID + "-find-prev");
    var nextBtn = $(MODAL_ID + "-find-next");
    var replaceBtn = $(MODAL_ID + "-find-replace");
    var replaceAllBtn = $(MODAL_ID + "-find-replace-all");
    var closeBtn = $(MODAL_ID + "-find-close");

    if (!input) return;

    // findInCode() scans and scrolls the editor; coalesce input events so a
    // fast typist does not run one search per character.
    var inputTimer = null;
    var newHandler = function () {
      if (inputTimer) clearTimeout(inputTimer);
      inputTimer = setTimeout(function () {
        inputTimer = null;
        findInCode(1);
      }, 80);
    };

    input.removeEventListener("input", newHandler);
    input.addEventListener("input", newHandler);

    if (prevBtn) {
      prevBtn.onclick = function () { findInCode(-1); };
    }
    if (nextBtn) {
      nextBtn.onclick = function () { findInCode(1); };
    }
    if (replaceBtn) {
      replaceBtn.onclick = function () {
        replaceInCode();
      };
    }
    if (replaceAllBtn) {
      replaceAllBtn.onclick = function () {
        replaceAllInCode();
      };
    }
    if (closeBtn) {
      closeBtn.onclick = closeFindReplace;
    }
  }

  function findInCode(direction) {
    if (!state.editor) return;
    var input = $(MODAL_ID + "-find-input");
    if (!input) return;
    var query = input.value;
    var text = getContentModule();
    if (!query) {
      setFindCount(0);
      clearSelection();
      return;
    }

    var lowerText = text.toLowerCase();
    var lowerQuery = query.toLowerCase();

    findMatches = [];
    var idx = 0;
    while ((idx = lowerText.indexOf(lowerQuery, idx)) !== -1) {
      findMatches.push(idx);
      idx += query.length;
    }

    setFindCount(findMatches.length);

    if (findMatches.length === 0) {
      clearSelection();
      return;
    }

    if (direction > 0) {
      findCurrentMatch++;
      if (findCurrentMatch >= findMatches.length) findCurrentMatch = 0;
    } else {
      findCurrentMatch--;
      if (findCurrentMatch < 0) findCurrentMatch = findMatches.length - 1;
    }

    var pos = findMatches[findCurrentMatch];
    selectRange(pos, pos + query.length);
  }

  function selectRange(start, end) {
    if (!state.editor) return;
    var view = getViewModule();
    if (!view) return;
    focusModule();
    view.dispatch({
      selection: { anchor: start, head: end },
      scrollIntoView: true,
    });
  }

  function clearSelection() {
    var view = getViewModule();
    if (!view) return;
    var head = view.state.selection.main.head;
    view.dispatch({ selection: { anchor: head, head: head } });
  }

  function replaceInCode() {
    if (!state.editor) return;
    var replaceInput = $(MODAL_ID + "-replace-input");
    if (!replaceInput) return;
    var replacement = replaceInput.value;
    if (hasSelectionModule()) {
      replaceSelectionModule(replacement);
      findInCode(1);
    }
  }

  function replaceAllInCode() {
    if (!state.editor) return;
    var input = $(MODAL_ID + "-find-input");
    var replaceInput = $(MODAL_ID + "-replace-input");
    if (!input || !replaceInput) return;
    var query = input.value;
    var replacement = replaceInput.value;
    if (!query) return;

    var text = getContentModule();
    var regex = new RegExp(escapeRegExp(query), "gi");
    var newText = text.replace(regex, replacement);
    setContentModule(newText);
    onLocalContentChange(getContentModule());

    updateCursorPosition();
    setFindCount(0);
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

   // ---- Download ----

   function getExtensionForLanguage(lang) {
     var map = {
       python: "py", typescript: "ts", javascript: "js", java: "java",
       c: "c", cpp: "cpp", csharp: "cs", go: "go", rust: "rs", ruby: "rb",
       php: "php", swift: "swift", kotlin: "kt", r: "r", scala: "scala",
       bash: "sh", sql: "sql", json: "json", xml: "xml", html: "html",
       yaml: "yaml", toml: "toml", markdown: "md", latex: "tex", css: "css",
       dockerfile: "dockerfile", graphql: "graphql", lua: "lua", perl: "pl",
       haskell: "hs", elixir: "ex", nim: "nim", plaintext: "txt",
       ini: "ini", proto: "proto", makefile: "Makefile", dart: "dart",
       cshtml: "cshtml", razor: "razor",
     };
     return map[lang] || "txt";
   }

   function downloadFile() {
     if (!state.editor) return;
     var content = getContentModule();
     var ext = getExtensionForLanguage(state.language);
     var filename = buildSafeDownloadFilename(state.filename, ext);
     var blob = new Blob([content], { type: "text/plain" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return {
    openFindReplace,
    closeFindReplace,
    findCurrentMatch,
    findMatches,
    wireFindBar,
    findInCode,
    selectRange,
    clearSelection,
    replaceInCode,
    replaceAllInCode,
    escapeRegExp,
    getExtensionForLanguage,
    downloadFile,
  };
}
