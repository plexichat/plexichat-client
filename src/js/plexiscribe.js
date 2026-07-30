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

import { FONTS, PARAGRAPH_STYLES, PAGE_SIZES } from './plexiscribe/styles.js';
import { createEditor, getContent, setContent, insertBlock, deleteBlock, updateBlockContent, getBlockAtPosition } from './plexiscribe/editor.js';
import { buildHomeTab, buildInsertTab, buildLayoutTab, buildReviewTab, wireRibbonActions } from './plexiscribe/toolbar.js';
import { serializeToStylesXml, serializeToManifestXml, serializeToPlexiscribe, loadFromPlexiscribe, parseContentXml } from './plexiscribe/document.js';
import { importFromMarkdown, importFromHTML, importFromPlainText } from './plexiscribe/import.js';
import { exportToHtml, exportToMarkdown, exportToText, downloadBlob } from './plexiscribe/export.js';
import { handleRemoteOp, handleRemoteSync, broadcastDelta } from './plexiscribe/collaboration.js';
import { showFindReplace, showInsertTable, showInsertImage, showInsertLink, showTableProperties } from './plexiscribe/dialogs.js';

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
    peers: new Map(),
    undoStack: [],
    redoStack: [],
    wordCount: 0,
    charCount: 0,
    pageCount: 1,
    currentPage: 1,
    zoom: 100,
    showRuler: true,
    darkMode: true,
    currentStyle: "Body_Text",
  };

  const PEER_COLORS = [
    "#b78bff", "#36c5ff", "#29d99b", "#ff9b6b",
    "#ff7b9c", "#ffd166", "#7bd1ff", "#c2ff8f",
  ];

  const EXPORT_FORMATS = ["html", "pdf", "md", "txt"];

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

  function colorForPeer(actorId) {
    if (actorId == null) return "#b78bff";
    let hash = 0;
    const s = String(actorId);
    for (let i = 0; i < s.length; i++) {
      hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    }
    return PEER_COLORS[hash % PEER_COLORS.length];
  }

  function formatTs(ts) {
    if (typeof window.formatTimestamp === "function") {
      try { return window.formatTimestamp(ts); } catch { /* fall through */ }
    }
    if (!ts) return "";
    const d = new Date(ts);
    return isNaN(d.getTime()) ? "" : d.toLocaleString();
  }

  function loadFonts() {
    const families = [];
    Object.values(FONTS).forEach(function (category) {
      category.forEach(function (f) {
        families.push(f.name.replace(/ /g, "+") + ":" + f.weights);
      });
    });
    if (document.querySelector('link[href*="fonts.googleapis.com/css2?family="]')) return;
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?" + families.map(function (f) { return "family=" + f; }).join("&") + "&display=swap";
    document.head.appendChild(link);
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
    if (!state.readOnly) {
      clearTimeout(state.saveTimer);
      state.saveTimer = setTimeout(persistSnapshot, AUTO_SAVE_INTERVAL_MS);
    }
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
    state.editor.element.focus();
    document.execCommand(command, false, value);
  }

  function toggleBold() { applyStyle("bold"); }
  function toggleItalic() { applyStyle("italic"); }
  function toggleUnderline() { applyStyle("underline"); }
  function toggleStrikethrough() { applyStyle("strikeThrough"); }
  function toggleSuperscript() { applyStyle("superscript"); }
  function toggleSubscript() { applyStyle("subscript"); }

function insertLink(url) {
     if (state.readOnly || !state.editor) return;
     var trimmedUrl = (url || "").trim();
     if (!trimmedUrl) return;
     if (!/^https?:\/\//i.test(trimmedUrl) && !/^\//i.test(trimmedUrl) && !/^mailto:/i.test(trimmedUrl)) {
       if (typeof window.showToast === "function") {
         window.showToast("Invalid URL protocol. Only http, https, mailto, and relative paths are allowed.", "error");
       }
       return;
     }
     state.editor.element.focus();
     var sel = window.getSelection();
     if (!sel.toString()) {
       document.execCommand("insertHTML", false, '<a href="' + escapeHtmlText(trimmedUrl) + '">' + escapeHtmlText(trimmedUrl) + "</a>");
     } else {
       document.execCommand("createLink", false, trimmedUrl);
     }
   }

  function setFont(fontName) {
    applyStyle("fontName", fontName);
    updateToolbarState();
  }

  function setFontSize(sizePt) {
    applyStyle("fontSize", String(sizePt));
    updateToolbarState();
  }

  function setTextColor(color) { applyStyle("foreColor", color); }
  function setHighlight(color) { applyStyle("hiliteColor", color); }

  function setTextAlign(align) {
    var cmd = "justify" + align.charAt(0).toUpperCase() + align.slice(1);
    applyStyle(cmd);
  }

  function indent() { applyStyle("indent"); }
  function outdent() { applyStyle("outdent"); }
  function insertOrderedList() { applyStyle("insertOrderedList"); }
  function insertUnorderedList() { applyStyle("insertUnorderedList"); }
  function insertHorizontalRule() { applyStyle("insertHorizontalRule"); }

  function applyParagraphStyle(styleName) {
    if (state.readOnly || !state.editor) return;
    var style = PARAGRAPH_STYLES[styleName];
    if (!style) return;
    state.currentStyle = styleName;
    state.editor.element.focus();

    if (styleName === "Heading_1") { applyStyle("formatBlock", "h1"); applyHeadingStyle(style); return; }
    if (styleName === "Heading_2") { applyStyle("formatBlock", "h2"); applyHeadingStyle(style); return; }
    if (styleName === "Heading_3") { applyStyle("formatBlock", "h3"); applyHeadingStyle(style); return; }
    if (styleName === "Heading_4") { applyStyle("formatBlock", "h4"); applyHeadingStyle(style); return; }
    if (styleName === "Code_Block") { applyStyle("formatBlock", "pre"); return; }
    if (styleName === "Quote") { applyStyle("formatBlock", "blockquote"); return; }
    if (styleName === "Bullet_List") { insertUnorderedList(); return; }
    if (styleName === "Numbered_List") { insertOrderedList(); return; }

    applyStyle("formatBlock", "p");
    applyInlineStyle(style);
  }

  function applyHeadingStyle(style) {
    if (!state.editor) return;
    var sel = window.getSelection();
    if (!sel.rangeCount) return;
    var node = sel.anchorNode;
    while (node && node !== state.editor.element) {
      if (node.nodeType === 1 && /^H[1-4]$/.test(node.tagName)) {
        Object.assign(node.style, {
          fontFamily: style.font,
          fontWeight: style.weight,
          color: style.color,
          lineHeight: style.lineHeight,
          textAlign: style.align || "left",
        });
        return;
      }
      node = node.parentNode;
    }
  }

  function applyInlineStyle(style) {
    if (!state.editor) return;
    var sel = window.getSelection();
    if (!sel.rangeCount) return;
    var node = sel.anchorNode;
    while (node && node !== state.editor.element) {
      if (node.nodeType === 1) {
        Object.assign(node.style, {
          fontFamily: style.font,
          fontSize: style.size + "pt",
          fontWeight: style.weight,
          color: style.color,
          lineHeight: style.lineHeight,
          textAlign: style.align || "left",
        });
        return;
      }
      node = node.parentNode;
    }
  }

  function updateToolbarState() {
    var fontSizeEl = document.querySelector('[data-action="fontsize"]');
    if (fontSizeEl && state.editor) {
      var sel = window.getSelection();
      if (sel.rangeCount) {
        var node = sel.anchorNode;
        if (node && node.parentElement) {
          var parent = node.nodeType === 3 ? node.parentElement : node;
          var fs = window.getComputedStyle(parent).fontSize;
          if (fs) {
            var pt = Math.round(parseFloat(fs) * 72 / 96);
            fontSizeEl.value = String(pt);
          }
          var ff = window.getComputedStyle(parent).fontFamily;
          if (ff) {
            var fontSelect = document.querySelector('[data-action="font"]');
            if (fontSelect) {
              var name = ff.split(",")[0].replace(/['"]/g, "").trim();
              if (fontSelect.querySelector('option[value="' + name + '"]')) {
                fontSelect.value = name;
              }
            }
          }
        }
      }
    }
  }

  function updateWordCount() {
    if (!state.editor) return;
    var text = state.editor.element.innerText || "";
    state.wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
    state.charCount = text.length;
    updateStatusBar();
  }

  // ---- Undo / Redo ----

function saveUndoState() {
     if (!state.editor) return;
     state.undoStack.push(state.editor.element.innerHTML);
     if (state.undoStack.length > 100) state.undoStack.shift();
     state.redoStack = [];
     updateUndoButtons();
   }

   function undo() {
     if (state.undoStack.length === 0 || !state.editor) return;
     var editor = state.editor;
     if (typeof editor.undo === 'function') {
       editor.undo();
       updateUndoButtons();
       updateStatusBar();
       return;
     }
     state.redoStack.push(editor.element.innerHTML);
     editor.element.innerHTML = state.undoStack.pop();
     editor.element.focus();
     updateUndoButtons();
     updateStatusBar();
   }

   function redo() {
     if (state.redoStack.length === 0 || !state.editor) return;
     var editor = state.editor;
     if (typeof editor.redo === 'function') {
       editor.redo();
       updateUndoButtons();
       updateStatusBar();
       return;
     }
     state.undoStack.push(editor.element.innerHTML);
     editor.element.innerHTML = state.redoStack.pop();
     editor.element.focus();
     updateUndoButtons();
     updateStatusBar();
   }

  function updateUndoButtons() {
    var undoBtn = $(MODAL_ID + "-undo");
    var redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = state.undoStack.length === 0;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0;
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
      var before = sel.anchorNode.textContent;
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
      document.execCommand("insertText", false, replacement);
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
    if (!state.artifactId || state.readOnly || state.closed) return;
    var docData = serializeToPlexiscribe();
    try {
      if (typeof window.PlexiAPI !== "undefined" &&
          typeof window.PlexiAPI.updateArtifact === "function") {
        var res = await window.PlexiAPI.updateArtifact(state.artifactId, {
          payload: { document: docData },
          summary: state.wordCount + " words",
        });
      }
    } catch (e) {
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

  function switchRibbonTab(tabName) {
    document.querySelectorAll(".plexiscribe-ribbon-tab").forEach(function (t) {
      t.classList.toggle("active", t.dataset.tab === tabName);
    });
    document.querySelectorAll(".plexiscribe-ribbon-panel").forEach(function (p) {
      p.classList.toggle("active", p.dataset.panel === tabName);
    });
  }

  function changeZoom(delta) {
    state.zoom = Math.max(50, Math.min(200, state.zoom + delta));
    setZoom(state.zoom);
  }

  function setZoom(level) {
    state.zoom = level;
    if (state.editor) {
      state.editor.element.style.transform = "scale(" + (level / 100) + ")";
      state.editor.element.style.transformOrigin = "top center";
    }
    updateStatusBar();
  }

  function setPageOrientation(orientation) {
    if (!state.editor) return;
    if (orientation === "landscape") {
      state.editor.element.style.maxWidth = "297mm";
      state.editor.element.style.minHeight = "210mm";
    } else {
      state.editor.element.style.maxWidth = "210mm";
      state.editor.element.style.minHeight = "297mm";
    }
  }

  function toggleRuler() {
    state.showRuler = !state.showRuler;
    var ruler = $(MODAL_ID + "-ruler");
    if (ruler) ruler.classList.toggle("hidden", !state.showRuler);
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
            createEditor(wrap);
            if (state.artifact) {
              loadFromPlexiscribe(state.artifact.payload && state.artifact.payload.document);
            }
            if (state.editor && state.editor.element) {
              state.editor.element.addEventListener("input", onEditorChange);
              state.editor.element.addEventListener("keydown", onEditorKeydown);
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
        createEditor(wrap);
        if (state.artifact) {
          loadFromPlexiscribe(state.artifact.payload && state.artifact.payload.document);
        }
        if (state.editor && state.editor.element) {
          state.editor.element.addEventListener("input", onEditorChange);
          state.editor.element.addEventListener("keydown", onEditorKeydown);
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
           } catch (e) {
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
     } catch (e) {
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

   // handleRemoteOp and handleRemoteSync are imported from collaboration.js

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
    exportDocument: exportDocument,
    printDocument: printDocument,
  };
})();

window.PlexiscribeManager = PlexiscribeManager;
