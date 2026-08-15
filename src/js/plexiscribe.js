/**
 * Plexiscribe WYSIWYG Document Editor
 *
 * A full word processor artifact for Plexichat with a ribbon toolbar, page
 * layout, find/replace, undo/redo, font library (30+ fonts), paragraph
 * styles, export (HTML/PDF/MD/TXT), and real-time collaboration via the
 * same WebSocket fabric used by the whiteboard and code editor.
 *
 * Entry points (called by the artifacts pane / G12 create flow):
 *   window.openPlexiscribe(artifact)
 *   window.createPlexiscribe(scope?)
 */

import { FONTS } from './plexiscribe/styles.js';
import { createEditor } from './plexiscribe/editor.js';
import { buildHomeTab, buildInsertTab, buildLayoutTab, buildReviewTab, wireRibbonActions } from './plexiscribe/toolbar.js';
import { serializeToPlexiscribe, loadFromPlexiscribe } from './plexiscribe/document.js';
import { createOtClient, diffBlocks, normalizeBlocks } from './plexiscribe/ot.js';
import { exportToMarkdown } from './plexiscribe/export.js';
import {
  toggleInlineElement,
  applyInlineStyle,
  formatBlock as formatBlockCommand,
  setBlockAlign,
  toggleList,
  indentBlock,
  outdentBlock,
  replaceSelectionText,
} from './plexiscribe/format.js';

var PlexiscribeManager = (function () {
  "use strict";

  const MODAL_ID = "plexiscribe-modal";
  const SNAPSHOT_INTERVAL_MS = 10000;
  const AUTO_SAVE_INTERVAL_MS = 30000;
  const PHOSPHOR_ICON = "ph-file-text";

  const state = {
    artifact: null,
    artifactId: null,
    editor: null,
    readOnly: false,
    subscribed: false,
    closed: true,
    snapshotTimer: null,
    autoSaveTimer: null,
    saveTimer: null,
    emitTimer: null,
    mutationObserver: null,
    otClient: null,
    peers: new Map(),
    undoStack: [],
    redoStack: [],
    lastUndoPush: 0,
    wordCount: 0,
    charCount: 0,
    pageCount: 1,
    currentPage: 1,
    zoom: 100,
    showRuler: true,
    darkMode: true,
    currentStyle: "Body_Text",
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtmlText(text) {
    if (typeof window.escapeHtml === "function") return window.escapeHtml(text);
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function currentUserId() {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
  }

  function currentUserName() {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return "You";
    return me.username || me.display_name || ("User " + currentUserId());
  }

  function canEdit(artifact) {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return true;
    const myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
    const perms = me.permissions || me.server_permissions || {};
    if (typeof perms === "object" && perms["artifact.edit"]) return true;
    if (window.AppState && window.AppState.currentServer) {
      const sp = window.AppState.currentServer.permissions;
      if (sp && sp["artifact.edit"]) return true;
    }
    return false;
  }

  function loadFonts() {
    // Intentionally does not load external webfonts. Fetching fonts from
    // fonts.googleapis.com would leak document-editing usage to Google and
    // break air-gapped/offline self-hosted deployments. The font picker still
    // lists the catalog; faces not present on the device fall back to the UI
    // font stack.
  }

  function resolveScope(scope) {
    if (scope && (scope.conversation_id || scope.server_id || scope.channel_id)) {
      return Object.assign({}, scope);
    }
    var channel = window.AppState && window.AppState.currentChannel;
    var server = window.AppState && window.AppState.currentServer;
    var serverId = server && server.id ? server.id : channel && channel.server_id;
    var channelType = channel && channel.channel_type;
    var isDM = channelType === "dm" || channelType === "group_dm" || channelType === "notes" || !serverId || String(serverId) === "0";
    if (isDM && channel) return { conversation_id: channel.id };
    var out = {};
    if (serverId) out.server_id = serverId;
    if (channel) out.channel_id = channel.id;
    return out;
  }

  // ---- Event Handlers ----

  function onEditorChange() {
    updateWordCount();
    pushUndoSnapshot();
    if (!state.readOnly) {
      clearTimeout(state.saveTimer);
      state.saveTimer = setTimeout(persistSnapshot, AUTO_SAVE_INTERVAL_MS);
      emitGranularOps();
    }
  }

  // ---- Operational transform (character-level co-editing) ----
  //
  // The block model (``state.otClient.doc``) is the source of truth. On each
  // local edit we diff the new DOM content against the model, turn the diff
  // into granular ops (character-level text ops keyed by stable block id plus
  // structural block ops), apply them optimistically, and ship them over the
  // gateway (opcode 62). Peers transform incoming ops against their own
  // pending queue before applying, so concurrent edits merge instead of
  // clobbering — see plexiscribe/ot.js.

  function ensureOtClient() {
    if (state.otClient) return;
    const blocks = state.editor
      ? normalizeBlocks(state.editor.getContent().blocks)
      : [];
    state.otClient = createOtClient(currentUserId() || "anon", { blocks });
  }

  function emitGranularOps() {
    if (state.readOnly || state.closed || !state.artifactId || !state.editor) return;
    ensureOtClient();
    const newBlocks = state.editor.getContent().blocks;
    const ops = diffBlocks(state.otClient.doc.blocks, newBlocks);
    for (const op of ops) {
      const full = state.otClient.localOp(op);
      sendLocalOp(full);
    }
  }

  function sendLocalOp(op) {
    if (
      typeof window.WebSocketManager === "undefined" ||
      typeof window.WebSocketManager.sendArtifactOp !== "function"
    ) {
      return;
    }
    // The wire op must not carry the private base snapshot.
    const wireOp = Object.assign({}, op);
    delete wireOp._base;
    window.WebSocketManager.sendArtifactOp(state.artifactId, wireOp.op_type, wireOp);
  }

  // Inline formatting (bold/italic/color/...) mutates the DOM through
  // Selection/Range primitives that never fire an ``input`` event, so a
  // MutationObserver watches for those programmatic changes and emits granular
  // ``set_marks`` ops. Typing already emits via the ``input`` listener; the
  // diff is idempotent so overlapping notifications produce no extra ops.
  function observeEditorMutations() {
    if (typeof MutationObserver === "undefined" || !state.editor || !state.editor.element) return;
    if (state.mutationObserver) state.mutationObserver.disconnect();
    state.mutationObserver = new MutationObserver(function () {
      clearTimeout(state.emitTimer);
      state.emitTimer = setTimeout(emitGranularOps, 50);
    });
    state.mutationObserver.observe(state.editor.element, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function onEditorKeydown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      persistSnapshot();
      if (typeof window.showToast === "function") {
        window.showToast("Document saved", "success");
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "b") {
      e.preventDefault();
      toggleBold();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "i") {
      e.preventDefault();
      toggleItalic();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "u") {
      e.preventDefault();
      toggleUnderline();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "y") {
      e.preventDefault();
      redo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "f") {
      e.preventDefault();
      openFindReplace();
    }
    if (e.key === "Escape") {
      closeFindReplace();
    }
  }

  // ---- Text Formatting ----

  function applyStyle(command, value) {
    if (state.readOnly || !state.editor) return;
    pushUndoSnapshot();
    state.editor.element.focus();
    var editorEl = state.editor.element;

    switch (command) {
      case "bold":
      case "italic":
      case "underline":
      case "strikeThrough":
      case "superscript":
      case "subscript":
        toggleInlineElement(command, editorEl);
        break;
      case "foreColor":
      case "hiliteColor":
      case "fontName":
      case "fontSize":
        applyInlineStyle(command, value, editorEl);
        break;
      case "formatBlock":
        formatBlockCommand(value, editorEl);
        break;
      case "justifyLeft":
        setBlockAlign("left", editorEl);
        break;
      case "justifyCenter":
        setBlockAlign("center", editorEl);
        break;
      case "justifyRight":
        setBlockAlign("right", editorEl);
        break;
      case "justifyFull":
        setBlockAlign("justify", editorEl);
        break;
      case "insertUnorderedList":
        toggleList("ul", editorEl);
        break;
      case "insertOrderedList":
        toggleList("ol", editorEl);
        break;
      case "indent":
        indentBlock(editorEl);
        break;
      case "outdent":
        outdentBlock(editorEl);
        break;
      case "insertHorizontalRule":
        insertHorizontalRule();
        break;
      default:
        break;
    }
  }

  function toggleBold() { applyStyle("bold"); }
  function toggleItalic() { applyStyle("italic"); }
  function toggleUnderline() { applyStyle("underline"); }

  // ---- Undo / Redo ----

  function updateWordCount() {
    if (!state.editor) return;
    var text = state.editor.element.innerText || "";
    state.wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
    state.charCount = text.length;
    updateStatusBar();
  }

  // ---- Undo / Redo ----

  function updateUndoButtons() {
    var undoBtn = $(MODAL_ID + "-undo");
    var redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = state.undoStack.length === 0 || state.readOnly;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0 || state.readOnly;
  }

  // Record a document snapshot for undo. Coalesces rapid keystrokes into one
  // undo step and caps history so long sessions stay bounded. Called on user
  // input (typing/paste) and on formatting commands via ``applyStyle``. Remote
  // op application goes through ``renderFromModel`` and intentionally does NOT
  // push here, so a peer's edit is never accidentally undone by local undo.
  function pushUndoSnapshot() {
    if (!state.editor || !state.editor.element) return;
    var html = state.editor.element.innerHTML;
    var top = state.undoStack[state.undoStack.length - 1];
    if (top === html) return;
    var now = Date.now();
    if (state.lastUndoPush && now - state.lastUndoPush < 400 && state.undoStack.length) {
      state.undoStack[state.undoStack.length - 1] = html;
    } else {
      state.undoStack.push(html);
      if (state.undoStack.length > 100) state.undoStack.shift();
    }
    state.lastUndoPush = now;
    state.redoStack = [];
    updateUndoButtons();
  }

  // After the DOM is restored from undo/redo history, bring the OT block model
  // back in line so subsequent edits diff against the restored document.
  function resyncOtFromDom() {
    if (!state.editor) return;
    ensureOtClient();
    state.otClient.replaceAll(normalizeBlocks(state.editor.getContent().blocks));
    updateWordCount();
  }

  function undo() {
    if (state.undoStack.length === 0 || !state.editor) return;
    var editor = state.editor;
    state.redoStack.push(editor.element.innerHTML);
    editor.element.innerHTML = state.undoStack.pop();
    editor.element.focus();
    resyncOtFromDom();
    updateUndoButtons();
    updateStatusBar();
    if (!state.readOnly) persistSnapshot();
  }

  function redo() {
    if (state.redoStack.length === 0 || !state.editor) return;
    var editor = state.editor;
    state.undoStack.push(editor.element.innerHTML);
    editor.element.innerHTML = state.redoStack.pop();
    editor.element.focus();
    resyncOtFromDom();
    updateUndoButtons();
    updateStatusBar();
    if (!state.readOnly) persistSnapshot();
  }

  // ---- Find & Replace ----

  var findBarVisible = false;
  var findBarEl = null;

  function openFindReplace() {
    if (findBarVisible) {
      closeFindReplace();
      return;
    }
    findBarVisible = true;
    var container = $(MODAL_ID + "-editor-wrap");
    if (!container) return;
    if (!findBarEl) {
      findBarEl = document.createElement("div");
      findBarEl.className = "plexiscribe-findbar";
      findBarEl.id = MODAL_ID + "-findbar";
      findBarEl.innerHTML =
        '<input type="text" id="' + MODAL_ID + '-find-input" placeholder="Find..." />' +
        '<input type="text" id="' + MODAL_ID + '-replace-input" placeholder="Replace..." />' +
        '<span class="find-count" id="' + MODAL_ID + '-find-count">0</span>' +
        '<button id="' + MODAL_ID + '-find-prev"><i class="ph ph-arrow-up"></i></button>' +
        '<button id="' + MODAL_ID + '-find-next"><i class="ph ph-arrow-down"></i></button>' +
        '<button id="' + MODAL_ID + '-find-replace">Replace</button>' +
        '<button id="' + MODAL_ID + '-find-replace-all">Replace All</button>' +
        '<button id="' + MODAL_ID + '-find-close"><i class="ph ph-x"></i></button>';
    }
    if (!findBarEl.parentNode) {
      container.parentNode.insertBefore(findBarEl, container);
    }
    findBarEl.classList.remove("hidden");
    setTimeout(function () {
      var input = $(MODAL_ID + "-find-input");
      if (input) input.focus();
    }, 50);

    wireFindBar();
  }

  function closeFindReplace() {
    if (findBarEl && findBarEl.parentNode) {
      findBarEl.classList.add("hidden");
    }
    findBarVisible = false;
    if (state.editor) state.editor.element.focus();
  }

  function wireFindBar() {
    var input = $(MODAL_ID + "-find-input");
    var replaceInput = $(MODAL_ID + "-replace-input");
    var countEl = $(MODAL_ID + "-find-count");
    var prevBtn = $(MODAL_ID + "-find-prev");
    var nextBtn = $(MODAL_ID + "-find-next");
    var replaceBtn = $(MODAL_ID + "-find-replace");
    var replaceAllBtn = $(MODAL_ID + "-find-replace-all");
    var closeBtn = $(MODAL_ID + "-find-close");

    if (!input) return;

    var newInput = function () {
      if (!state.editor) return;
      var q = input.value;
      if (!q) {
        clearHighlights();
        if (countEl) countEl.textContent = "0";
        return;
      }
      var count = highlightMatches(q);
      if (countEl) countEl.textContent = String(count);
    };

    input.addEventListener("input", newInput);

    if (prevBtn) {
      prevBtn.addEventListener("click", function () {
        var q = input.value;
        if (q) findNext(q, -1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", function () {
        var q = input.value;
        if (q) findNext(q, 1);
      });
    }
    if (replaceBtn && replaceInput) {
      replaceBtn.addEventListener("click", function () {
        var q = input.value;
        var r = replaceInput.value;
        if (q) replaceNext(q, r);
      });
    }
    if (replaceAllBtn && replaceInput) {
      replaceAllBtn.addEventListener("click", function () {
        var q = input.value;
        var r = replaceInput.value;
        if (q) replaceAll(q, r);
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener("click", closeFindReplace);
    }
  }

  var highlightRanges = [];

  function highlightMatches(query) {
    if (!state.editor) return 0;
    clearHighlights();
    var el = state.editor.element;
    var html = el.innerHTML;
    var lowerHtml = html.toLowerCase();
    var q = query.toLowerCase();
    var count = 0;
    var idx = 0;
    highlightRanges = [];
    while ((idx = lowerHtml.indexOf(q, idx)) !== -1) {
      highlightRanges.push({ start: idx, end: idx + q.length });
      count++;
      idx += q.length;
    }
    if (count > 0) {
      var result = [];
      var last = 0;
      for (var i = 0; i < highlightRanges.length; i++) {
        var r = highlightRanges[i];
        result.push(html.substring(last, r.start));
        result.push('<mark class="plexiscribe-find-highlight">');
        result.push(html.substring(r.start, r.end));
        result.push("</mark>");
        last = r.end;
      }
      result.push(html.substring(last));
      el.innerHTML = result.join("");
    }
    return count;
  }

  function clearHighlights() {
    if (!state.editor) return;
    var el = state.editor.element;
    var marks = el.querySelectorAll("mark.plexiscribe-find-highlight");
    if (marks.length) {
      for (var i = marks.length - 1; i >= 0; i--) {
        var m = marks[i];
        var parent = m.parentNode;
        if (parent) {
          parent.replaceChild(document.createTextNode(m.textContent), m);
          parent.normalize();
        }
      }
    }
    highlightRanges = [];
  }

  function findNext(query, dir) {
    if (!state.editor) return;
    var text = state.editor.element.innerText || "";
    var q = query.toLowerCase();
    var content = text.toLowerCase();
     var sel = window.getSelection();
     var startIdx = 0;
     if (sel.rangeCount && sel.anchorNode) {
       var full = sel.anchorNode.textContent;
      if (sel.anchorNode.nodeType === 3) {
        startIdx = sel.anchorNode.parentNode ? sel.anchorNode.parentNode.innerText.indexOf(full) : 0;
      }
    }
    var idx;
    if (dir > 0) {
      idx = content.indexOf(q, startIdx + 1);
      if (idx === -1) idx = content.indexOf(q, 0);
    } else {
      idx = content.lastIndexOf(q, startIdx - 1);
      if (idx === -1) idx = content.lastIndexOf(q);
    }
    if (idx !== -1) {
      selectRange(idx, idx + q.length);
    }
  }

  function selectRange(start, end) {
    if (!state.editor) return;
    var el = state.editor.element;
    el.focus();
    var range = document.createRange();
    var charIndex = 0;
    var found = false;
    function traverseNodes(node) {
      if (found || node.nodeType === 3) {
        if (charIndex + node.textContent.length >= start && !found) {
          range.setStart(node, start - charIndex);
          found = true;
        }
        if (found && charIndex + node.textContent.length >= end) {
          range.setEnd(node, end - charIndex);
          found = "done";
        }
        charIndex += node.textContent.length;
      } else if (node.nodeType === 1 && node.childNodes) {
        for (var i = 0; i < node.childNodes.length; i++) {
          traverseNodes(node.childNodes[i]);
          if (found === "done") break;
        }
      }
    }
    traverseNodes(el);
    if (found) {
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  function replaceNext(query, replacement) {
    if (!state.editor) return;
    var sel = window.getSelection();
    if (sel.rangeCount && sel.toString().toLowerCase() === query.toLowerCase()) {
      replaceSelectionText(replacement);
      clearHighlights();
      updateWordCount();
      openFindReplace();
    } else {
      findNext(query, 1);
    }
  }

  function replaceAll(query, replacement) {
    if (!state.editor) return;
    var el = state.editor.element;
    el.focus();
    var body = el.innerHTML;
    var regex = new RegExp(escapeRegExp(query), "gi");
    el.innerHTML = body.replace(regex, replacement);
    clearHighlights();
    updateWordCount();
    updateStatusBar();
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // ---- Snapshot Persistence ----

  async function persistSnapshot() {
    if (!state.artifactId || state.readOnly || state.closed || !state.editor) return;
    ensureOtClient();
    var docData = serializeToPlexiscribe(
      state.otClient && state.otClient.doc ? state.otClient.doc : state.editor.getContent()
    );
     try {
       if (typeof window.PlexiAPI !== "undefined" &&
           typeof window.PlexiAPI.updateArtifact === "function") {
         await window.PlexiAPI.updateArtifact(state.artifactId, {
           payload: { document: docData },
         });
       }
     } catch {
       // best-effort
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

  // ---- Ribbon Toolbar ----

  function buildRibbonToolbarHtml(editor) {
    var root = document.createElement("div");
    root.innerHTML =
      '<div class="plexiscribe-ribbon">' +
      '<div class="plexiscribe-ribbon-tabs">' +
      ['Home', 'Insert', 'Layout', 'Review'].map(function (name, i) {
        return '<button class="plexiscribe-ribbon-tab' + (i === 0 ? " active" : "") + '" data-tab="' + name.toLowerCase() + '">' + name + "</button>";
      }).join("") +
      "</div>" +
      '<div class="plexiscribe-ribbon-panels"></div>' +
      "</div>";

    var panelContainer = root.querySelector(".plexiscribe-ribbon-panels");
    panelContainer.appendChild(buildHomeTab(panelContainer, editor));
    panelContainer.appendChild(buildInsertTab(panelContainer, editor));
    panelContainer.appendChild(buildLayoutTab(panelContainer, editor));
    panelContainer.appendChild(buildReviewTab(panelContainer, editor));

    return root.innerHTML;
   }

   // ---- Modal Setup ----

  function ensureModal() {
    if ($(MODAL_ID)) return;

    var ribbonHtml = buildRibbonToolbarHtml(state.editor);

    var editorHtml =
      '<div class="plexiscribe-page-container">' +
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
        onOpen: function () {
          var wrap = $(MODAL_ID + "-editor-wrap");
          if (wrap && !state.editor) {
            state.editor = createEditor(wrap);
            if (state.artifact && state.artifact.payload && state.artifact.payload.document) {
              loadFromPlexiscribe(state.artifact.payload.document).then(function (loaded) {
                if (state.editor && loaded && loaded.doc) {
              state.editor.setContent(loaded.doc);
              state.otClient = null;
              ensureOtClient();
            }
              });
            }
            if (state.editor && state.editor.element) {
              state.editor.element.addEventListener("input", onEditorChange);
              state.editor.element.addEventListener("keydown", onEditorKeydown);
              observeEditorMutations();
            }
            wireRibbonActions($(MODAL_ID));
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
              '<button class="icon-btn" id="' + MODAL_ID + '-print" title="Print"><i class="ph ph-printer"></i></button>' +
              '<button class="icon-btn" data-close title="Close"><i class="ph ph-x"></i></button>' +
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
        if (state.artifact && state.artifact.payload && state.artifact.payload.document) {
          loadFromPlexiscribe(state.artifact.payload.document).then(function (loaded) {
            if (state.editor && loaded && loaded.doc) {
              state.editor.setContent(loaded.doc);
              state.otClient = null;
              ensureOtClient();
            }
          });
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

  // ---- Open / Create / Close ----

  function openPlexiscribe(artifact) {
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Cannot open: missing artifact.", "error");
      }
      return;
    }
    if (artifact.artifact_type && artifact.artifact_type !== "plexiscribe") {
      if (typeof window.showToast === "function") {
        window.showToast("That artifact is not a Plexiscribe document.", "info");
      }
      return;
    }

    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.undoStack = [];
    state.redoStack = [];
    state.peers = new Map();

    ensureModal();

    if (typeof window.ArtifactPanel !== "undefined" &&
        typeof window.ArtifactPanel.openPanel === "function") {
      window.ArtifactPanel.openPanel(MODAL_ID);
    }

    if (!state.readOnly) {
      startSnapshotTimer();
    }

    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }
  }

  async function createPlexiscribe(scope) {
    if (typeof window.PlexiAPI === "undefined" ||
        typeof window.PlexiAPI.createArtifact !== "function") {
      if (typeof window.showToast === "function") {
        window.showToast("Artifact API unavailable.", "error");
      }
      return;
    }

    var target = resolveScope(scope);
    var titled = (currentUserName() || "User") + "'s Document";
    var emptyDoc = JSON.stringify({
      version: 1,
      created_at: Date.now(),
      metadata: { author_id: currentUserId(), author_name: currentUserName(), word_count: 0 },
      document: { content_html: "" },
      media: [],
    });

    var body = Object.assign({}, target, {
      artifact_type: "plexiscribe",
      title: titled,
      summary: "Plexiscribe document",
      status: "completed",
      payload: { document: emptyDoc },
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
    openPlexiscribe(artifact);
  }

  function closePlexiscribe() {
    if (state.closed) return;
    if (state.snapshotTimer) {
      clearInterval(state.snapshotTimer);
      state.snapshotTimer = null;
    }
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    if (state.emitTimer) {
      clearTimeout(state.emitTimer);
      state.emitTimer = null;
    }
    if (state.mutationObserver) {
      state.mutationObserver.disconnect();
      state.mutationObserver = null;
    }

    if (state.artifactId && !state.readOnly) {
      persistSnapshot();
    }

    if (state.subscribed && state.artifactId) {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.unsubscribeArtifact === "function") {
        window.WebSocketManager.unsubscribeArtifact(state.artifactId);
      }
      state.subscribed = false;
    }

    state.peers = new Map();
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    state.editor = null;

    if (typeof window.ArtifactPanel !== "undefined" &&
        typeof window.ArtifactPanel.closePanel === "function") {
      window.ArtifactPanel.closePanel(MODAL_ID);
    } else {
      var modal = $(MODAL_ID);
      if (modal) {
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
      }
    }
  }

   // ---- Export ----

   async function exportDocument(format) {
     if (!state.artifactId) return;
     try {
       if (typeof window.PlexiAPI !== "undefined" &&
           typeof window.PlexiAPI.exportArtifact === "function") {
         var res = await window.PlexiAPI.exportArtifact(state.artifactId, format);
         if (res && !res.error && res.data) {
           try {
             var byteChars = atob(res.data);
             var byteNums = new Array(byteChars.length);
             for (var i = 0; i < byteChars.length; i++) byteNums[i] = byteChars.charCodeAt(i);
             var byteArr = new Uint8Array(byteNums);
             var blob = new Blob([byteArr], { type: res.content_type || "application/octet-stream" });
             var url = URL.createObjectURL(blob);
             var a = document.createElement("a");
             a.href = url;
             a.download = res.filename || ("document." + format);
             a.click();
             URL.revokeObjectURL(url);
             if (typeof window.showToast === "function") {
               window.showToast("Exported as " + format.toUpperCase(), "success");
             }
            } catch {
              if (typeof window.showToast === "function") {
                window.showToast("Export processing error.", "error");
              }
            }
         } else {
           if (typeof window.showToast === "function") {
             window.showToast("Export failed: " + (res && res.error ? res.error.message : "unknown"), "error");
           }
         }
       } else {
         clientSideExport(format);
       }
      } catch {
        if (typeof window.showToast === "function") {
          window.showToast("Export failed.", "error");
        }
      }
   }

function clientSideExport(format) {
      if (!state.editor) return;
      var content = state.editor.element.innerHTML;
      var text = state.editor.element.innerText || "";
      var title = state.artifact ? state.artifact.title : "Document";

      switch (format) {
        case "html":
          downloadBlob(
            '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + escapeHtmlText(title) + '</title></head><body>' + content + "</body></html>",
            "document.html",
            "text/html"
          );
          if (typeof window.showToast === "function") { window.showToast("Exported as HTML", "success"); }
          break;
        case "md":
          downloadBlob(exportToMarkdown({ blocks: [{ type: "paragraph", content: content }] }), "document.md", "text/markdown");
          if (typeof window.showToast === "function") { window.showToast("Exported as Markdown", "success"); }
          break;
        case "txt":
          downloadBlob(text, "document.txt", "text/plain");
          if (typeof window.showToast === "function") { window.showToast("Exported as Text", "success"); }
          break;
        case "pdf":
          // PDF export client-side: open print dialog with print-friendly styles
          printDocument();
          break;
        default:
          if (typeof window.showToast === "function") {
            window.showToast(format.toUpperCase() + " export is not available client-side.", "error");
          }
          break;
      }
    }

    function printDocument() {
      if (!state.editor) return;
      var content = state.editor.element.innerHTML;
      var title = state.artifact ? state.artifact.title : "Document";
      var win = window.open("", "_blank");
      if (!win) return;
      win.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + escapeHtmlText(title) + "</title>");
      win.document.write("<style>@page{margin:2cm}body{font-family:serif;line-height:1.6;color:#000}h1,h2,h3{page-break-after:avoid}pre,blockquote{page-break-inside:avoid}</style>");
      win.document.write("</head><body>" + content + "</body></html>");
      win.document.close();
      win.focus();
      win.print();
    }

    // ---- Collaboration (WebSocket) ----

  function renderFromModel() {
    if (!state.editor || !state.otClient) return;
    var caret = captureCaret();
    state.editor.setContent({ blocks: state.otClient.doc.blocks });
    restoreCaret(caret);
    updateWordCount();
    updateStatusBar();
  }

  function captureCaret() {
    if (!state.editor || !state.editor.element) return null;
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    var node = sel.anchorNode;
    if (!node || !state.editor.element.contains(node)) return null;
    var blockNode = node.nodeType === 1 ? node : node.parentElement;
    while (blockNode && blockNode !== state.editor.element) {
      if (blockNode.getAttribute && blockNode.getAttribute("data-block-id")) break;
      blockNode = blockNode.parentElement;
    }
    return {
      blockId: blockNode && blockNode.getAttribute ? blockNode.getAttribute("data-block-id") : null,
      offset: sel.anchorOffset,
    };
  }

  function restoreCaret(caret) {
    if (!caret || !caret.blockId || !state.editor || !state.editor.element) return;
    var blockEl = null;
    var candidates = state.editor.element.querySelectorAll("[data-block-id]");
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].getAttribute("data-block-id") === caret.blockId) {
        blockEl = candidates[i];
        break;
      }
    }
    if (!blockEl) return;
    var textNode = blockEl.firstChild;
    if (!textNode || textNode.nodeType !== 3) {
      textNode = document.createTextNode("");
      blockEl.appendChild(textNode);
    }
    var offset = Math.min(caret.offset || 0, (textNode.textContent || "").length);
    var range = document.createRange();
    var sel = window.getSelection();
    range.setStart(textNode, offset);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // Apply a remote op (or a replayed one) to the OT model. Handles the legacy
  // full-document ``replace_all`` shape (``fullContent`` serialized string)
  // by parsing it into blocks first.
  async function applyRemoteOpAsync(op, seq) {
    ensureOtClient();
    if (op.op_type === "replace_all" && op.blocks == null && typeof op.fullContent === "string") {
      var loaded = await loadFromPlexiscribe(op.fullContent);
      if (loaded && loaded.doc) {
        state.otClient.receiveRemote(
          { op_type: "replace_all", blocks: normalizeBlocks(loaded.doc.blocks), client_id: op.client_id },
          seq
        );
      }
    } else {
      state.otClient.receiveRemote(op, seq);
    }
  }

  // Gateway-shaped handler (opcode 62): (artifactId, actorId, op, seq). The
  // ``seq`` is the server-assigned op order; our own ops echo back with the
  // same ``client_id`` and are treated as acknowledgements.
  function handleRemoteOp(artifactId, actorId, op, seq) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!op || typeof op.op_type !== "string") return;
    applyRemoteOpAsync(op, seq).then(function () {
      renderFromModel();
    });
  }

  // Gateway-shaped handler (opcode 63): (artifactId, snapshot, ops). The
  // snapshot is the artifact payload dict (``{ document: "<serialized doc>"
  // }``); ``ops`` are the persisted ops a late joiner must replay, in ``seq``
  // order.
  function handleRemoteSync(artifactId, snapshot, ops) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    ensureOtClient();
    var docString = snapshot && (snapshot.document || (snapshot.payload && snapshot.payload.document));
    var applySync = async function () {
      await applyReplayOps(ops);
      renderFromModel();
    };
    if (docString) {
      loadFromPlexiscribe(docString).then(async function (loaded) {
        if (!state.editor || !loaded || !loaded.doc) return;
        state.otClient.replaceAll(normalizeBlocks(loaded.doc.blocks));
        await applySync();
      });
    } else {
      applySync();
    }
  }

  async function applyReplayOps(ops) {
    if (!state.otClient || !ops || !ops.length) return;
    var sorted = ops.slice().sort(function (a, b) {
      return (Number(a.seq) || 0) - (Number(b.seq) || 0);
    });
    for (var i = 0; i < sorted.length; i++) {
      var entry = sorted[i];
      var op = entry.op;
      if (!op || typeof op.op_type !== "string") continue;
      if (op.client_id == null && entry.actor_id != null) {
        op.client_id = String(entry.actor_id);
      }
      await applyRemoteOpAsync(op, entry.seq);
    }
  }

  // Restore a saved revision: replace the local model, broadcast an
  // authoritative ``replace_all`` so peers converge, and flush a snapshot.
  function restoreDocument(fullContent) {
    if (!state.editor) return;
    loadFromPlexiscribe(fullContent).then(function (loaded) {
      if (!loaded || !loaded.doc) return;
      ensureOtClient();
      state.otClient.replaceAll(normalizeBlocks(loaded.doc.blocks));
      renderFromModel();
      if (
        typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function"
      ) {
        window.WebSocketManager.sendArtifactOp(state.artifactId, "replace_all", {
          blocks: state.otClient.doc.blocks,
          actor_id: currentUserId(),
        });
      }
      persistSnapshot();
    });
  }

  // ---- Revision history ----

  function openHistory() {
    if (!state.artifactId) {
      if (typeof window.showToast === "function") {
        window.showToast("No document is open.", "warning");
      }
      return;
    }
    if (
      typeof window.PlexiAPI === "undefined" ||
      typeof window.PlexiAPI.getArtifactOps !== "function"
    ) {
      if (typeof window.showToast === "function") {
        window.showToast("Revision history is unavailable.", "error");
      }
      return;
    }
    window.PlexiAPI.getArtifactOps(state.artifactId).then(function (res) {
      var ops = (res && (res.ops || (res.data && res.data.ops))) || [];
      renderHistoryPanel(ops);
    });
  }

  function renderHistoryPanel(ops) {
    closeHistory();
    var panel = document.createElement("div");
    panel.id = "plexiscribe-history-panel";
    panel.className = "plexiscribe-history-panel";
    var head = document.createElement("div");
    head.className = "plexiscribe-history-head";
    var title = document.createElement("h4");
    title.textContent = "Revision history";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.title = "Close";
    closeBtn.innerHTML = '<i class="ph ph-x"></i>';
    closeBtn.addEventListener("click", closeHistory);
    head.appendChild(title);
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var list = document.createElement("div");
    list.className = "plexiscribe-history-list";
    if (!ops.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscribe-history-empty";
      empty.textContent = "No saved revisions yet. Edits are recorded as you type.";
      list.appendChild(empty);
    } else {
      // Newest first.
      ops.slice().reverse().forEach(function (entry) {
        var row = document.createElement("div");
        row.className = "plexiscribe-history-row";
        var meta = document.createElement("div");
        meta.className = "plexiscribe-history-meta";
        var label = document.createElement("span");
        label.className = "plexiscribe-history-label";
        var when = entry.created_at ? formatTimestamp(String(entry.created_at)) : "";
        label.textContent = (entry.op_type || "edit") + (when ? " \u00b7 " + when : "");
        var actor = document.createElement("span");
        actor.className = "plexiscribe-history-actor";
        actor.textContent = entry.actor_id != null ? "by user " + entry.actor_id : "";
        meta.appendChild(label);
        meta.appendChild(actor);
        row.appendChild(meta);
        var op = entry.op || {};
        if (op.op_type === "replace_all" && typeof op.fullContent === "string") {
          var restoreBtn = document.createElement("button");
          restoreBtn.type = "button";
          restoreBtn.className = "btn btn-secondary btn-sm";
          restoreBtn.textContent = "Restore";
          restoreBtn.addEventListener("click", function () {
            restoreDocument(op.fullContent);
            if (typeof window.showToast === "function") {
              window.showToast("Revision restored", "success");
            }
          });
          row.appendChild(restoreBtn);
        }
        list.appendChild(row);
      });
    }
    panel.appendChild(list);
    var host = document.body;
    host.appendChild(panel);
  }

  function closeHistory() {
    var panel = document.getElementById("plexiscribe-history-panel");
    if (panel) panel.remove();
  }

  function formatTimestamp(value) {
    var num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return "";
    return new Date(num).toLocaleString();
  }

  // ---- Init ----

  function init() {
    loadFonts();

    window.openPlexiscribe = openPlexiscribe;
    window.createPlexiscribe = createPlexiscribe;
    if (!window.PlexiscribeManager) window.PlexiscribeManager = PlexiscribeManager;

    document.addEventListener("click", function (e) {
      if (findBarVisible) {
        var target = e.target;
        if (findBarEl && findBarEl.parentNode && !findBarEl.contains(target)) {
          var findInput = $(MODAL_ID + "-find-input");
          if (findInput && findInput !== target) {
            var isEditor = target && target.closest && target.closest(".plexiscribe-editor");
            if (!isEditor) {
              // do not close on editor clicks
            }
          }
        }
      }
    });
  }

  return {
    init: init,
    open: openPlexiscribe,
    create: createPlexiscribe,
    close: closePlexiscribe,
    handleRemoteOp: handleRemoteOp,
    handleRemoteSync: handleRemoteSync,
    openHistory: openHistory,
    exportDocument: exportDocument,
    printDocument: printDocument,
    undo: undo,
    redo: redo,
  };
})();

window.PlexiscribeManager = PlexiscribeManager;
