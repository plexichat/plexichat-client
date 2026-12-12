// Extracted verbatim from plexiscribe.js (lines 1829-2121)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { insertTableRow, deleteTableRow, insertTableColumn, deleteTableColumn, deleteTable } from "../plexiscribe/format.js";
import { generateNoteId, buildNotesSectionHtml, NOTE_REF_CLASS } from "../plexiscribe/notes.js";
import { createNoteSaveQueue } from "./note-save-queue.js";

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Account that owns a pending note write. Mirrors the identity seam used by
 * the settings sync writer: a debounced write queued by user A must never fire
 * after user B signs in, because the API client is re-pointed to B's session.
 */
function noteSaveOwner() {
  try {
    const st = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const id = st && st.currentUser ? st.currentUser.id : null;
    return id === null || id === undefined || id === "" ? "anonymous" : String(id);
  } catch {
    return "anonymous";
  }
}

// The most recently mounted notes UI owns the single in-flight queue. Bound
// once so a queued note edit is flushed when the tab is hidden/unloaded instead
// of being lost with the timer (pagehide also covers bfcache eviction).
let activeNoteSaveQueue = null;
if (typeof window !== "undefined" && typeof document !== "undefined" &&
    !window.PLEXICHAT_NOTE_SAVE_FLUSH_BOUND) {
  window.PLEXICHAT_NOTE_SAVE_FLUSH_BOUND = true;
  const flushActive = () => { if (activeNoteSaveQueue) activeNoteSaveQueue.flush(); };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushActive();
  });
  window.addEventListener("pagehide", flushActive);
}

export function createNotesUi(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function emitGranularOps(...a) { return ctx.emitGranularOps(...a); }
  function pushUndoSnapshot(...a) { return ctx.pushUndoSnapshot(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function editorRoot(...a) { return ctx.editorRoot(...a); }

  // Note bodies are edited one keystroke at a time; coalesce the full-document
  // draft writes so a long note does not issue one artifact update per key.
  const noteSaveQueue = createNoteSaveQueue({
    write: () => { void persistSnapshot(true); },
    ownerOf: () => ({
      owner: noteSaveOwner(),
      artifactId: state.artifactId == null ? null : String(state.artifactId),
    }),
  });
  activeNoteSaveQueue = noteSaveQueue;

  // ---- Table context menu ------------------------------------------------

  // The table menu is a role="menu" mounted on demand. Capture the invoking
  // control so every dismissal path hands focus back, and keep the keydown
  // listener bound only while the menu is mounted.
  let tableMenuPreviousFocus = null;
  let tableMenuKeyHandler = null;

  function wireTableContextMenu() {
    if (!state.editor || !state.editor.element) return;
    state.editor.element.addEventListener("contextmenu", function (e) {
      var target = e.target;
      var table = null;
      var node = target;
      while (node && node !== state.editor.element && node.nodeType === 1) {
        if (node.tagName.toLowerCase() === "table") {
          table = node;
          break;
        }
        node = node.parentElement;
      }
      if (!table) return;
      e.preventDefault();
      openTableMenu(e);
    });
  }

  function openTableMenu(event) {
    closeTableMenu();
    var menu = document.createElement("div");
    menu.className = "plexiscribe-table-menu";
    // A context menu is an ARIA menu: name it and mark its rows as menuitems
    // with a single roving tab stop instead of anonymous buttons.
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Table actions");
    var items = [
      { label: "Insert row above", action: function () { insertTableRow("above"); } },
      { label: "Insert row below", action: function () { insertTableRow("below"); } },
      { label: "Delete row", action: function () { deleteTableRow(); } },
      { label: "Insert column left", action: function () { insertTableColumn("left"); } },
      { label: "Insert column right", action: function () { insertTableColumn("right"); } },
      { label: "Delete column", action: function () { deleteTableColumn(); } },
      { label: "Delete table", action: function () { deleteTable(); } },
    ];
    items.forEach(function (item) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.setAttribute("tabindex", "-1");
      btn.textContent = item.label;
      btn.addEventListener("click", function () {
        item.action();
        state.dirty = true;
        closeTableMenu();
      });
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);

    // A keyboard invocation (ContextMenu / Shift+F10) reports 0,0. Anchor the
    // menu to the focused table instead of the viewport corner.
    var x = event.clientX;
    var y = event.clientY;
    if (!x && !y && document.activeElement &&
        typeof document.activeElement.getBoundingClientRect === "function") {
      var rect = document.activeElement.getBoundingClientRect();
      x = rect ? rect.left + 16 : x;
      y = rect ? rect.top + Math.min(rect.height || 0, 20) : y;
    }
    // Floor both axes at the shared 8px inset: on a viewport shorter than
    // the estimated menu height (items.length * 34 + 12) the Math.min above
    // alone went negative and clipped the first rows above the viewport.
    // The CSS cap (max-height: calc(100dvh - 16px) in plexiscribe.css) keeps
    // the used height inside that same inset pair, so the floored menu fits.
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - 180)) + "px";
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - items.length * 34 - 12)) + "px";

    // Capture the invoking control before focus moves into the menu: a
    // role="menu" is not in the tab order, so Escape is the way out and every
    // hide path must hand focus back instead of dropping it on <body>.
    var active = document.activeElement;
    tableMenuPreviousFocus = active && active !== document.body &&
      typeof active.focus === "function" ? active : null;

    var rows = function () {
      return Array.prototype.slice.call(menu.querySelectorAll('[role="menuitem"]'));
    };
    var focusItem = function (index) {
      var list = rows();
      if (list.length === 0) return;
      var at = ((index % list.length) + list.length) % list.length;
      list.forEach(function (row, i) { row.setAttribute("tabindex", i === at ? "0" : "-1"); });
      list[at].focus();
    };

    // The menu owns keydown while mounted, so repeated opens cannot stack
    // document-level listeners. Escape closes and restores focus; arrows rove
    // over the rows like the client's other ARIA menus.
    tableMenuKeyHandler = function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeTableMenu();
        return;
      }
      if (e.key === "Tab") {
        closeTableMenu();
        return;
      }
      var list = rows();
      if (list.length === 0) return;
      var at = list.indexOf(document.activeElement);
      var next;
      if (e.key === "ArrowDown") next = at < 0 ? 0 : at + 1;
      else if (e.key === "ArrowUp") next = at <= 0 ? list.length - 1 : at - 1;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = list.length - 1;
      else return;
      e.preventDefault();
      focusItem(next);
    };
    menu.addEventListener("keydown", tableMenuKeyHandler);
    focusItem(0);

    setTimeout(function () {
      document.addEventListener("mousedown", onTableMenuOutside, true);
    }, 0);
  }

  function onTableMenuOutside(e) {
    var menu = document.querySelector(".plexiscribe-table-menu");
    if (menu && !menu.contains(e.target)) closeTableMenu();
  }

  function closeTableMenu() {
    var menu = document.querySelector(".plexiscribe-table-menu");
    if (menu && tableMenuKeyHandler) {
      menu.removeEventListener("keydown", tableMenuKeyHandler);
    }
    tableMenuKeyHandler = null;
    if (menu) menu.remove();
    document.removeEventListener("mousedown", onTableMenuOutside, true);
    var previous = tableMenuPreviousFocus;
    tableMenuPreviousFocus = null;
    if (previous && typeof previous.focus === "function" &&
        typeof document.contains === "function" && document.contains(previous)) {
      previous.focus();
    }
  }

  // ---- Footnotes / Endnotes -----------------------------------------------

  function collectNotesFromDom() {
    var el = editorRoot();
    if (!el) return [];
    var notes = [];
    el.querySelectorAll("." + NOTE_REF_CLASS).forEach(function (sup) {
      notes.push({
        type: sup.getAttribute("data-note-type") === "endnote" ? "endnote" : "footnote",
        id: sup.getAttribute("data-note-id") || "",
        number: parseInt(sup.getAttribute("data-note-number"), 10) || 0,
        text: sup.getAttribute("data-note-text") || "",
      });
    });
    return notes;
  }

  // Renumber all note markers in document order (footnotes and endnotes are
  // numbered independently), keeping the visible digit in sync with the
  // data-note-number attribute so a reload/parse re-derives the same model.
  function renumberNotesInDom() {
    var el = editorRoot();
    if (!el) return;
    ["footnote", "endnote"].forEach(function (type) {
      var sups = el.querySelectorAll('.' + NOTE_REF_CLASS + '[data-note-type="' + type + '"]');
      var n = 0;
      sups.forEach(function (sup) {
        n += 1;
        sup.setAttribute("data-note-number", String(n));
        sup.textContent = String(n);
      });
    });
  }

  function insertNoteRefAtCaret(sup) {
    var sel = window.getSelection && window.getSelection();
    if (!sel || !sel.rangeCount) return false;
    var range = sel.getRangeAt(0);
    range.collapse(false);
    range.insertNode(sup);
    range.setStartAfter(sup);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  function insertNote(type) {
    if (state.readOnly || !state.editor) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    var el = editorRoot();
    if (!el) return;
    var t = type === "endnote" ? "endnote" : "footnote";
    el.focus();
    pushUndoSnapshot();
    var id = generateNoteId();
    var existing = el.querySelectorAll('.' + NOTE_REF_CLASS + '[data-note-type="' + t + '"]');
    var number = existing.length + 1;
    var sup = document.createElement("sup");
    sup.className = NOTE_REF_CLASS;
    sup.contentEditable = "false";
    sup.setAttribute("data-note-type", t);
    sup.setAttribute("data-note-id", id);
    sup.setAttribute("data-note-number", String(number));
    sup.setAttribute("data-note-text", "");
    sup.textContent = String(number);
    if (!insertNoteRefAtCaret(sup)) {
      if (typeof window.showToast === "function") window.showToast("Place the cursor in the document first.", "info");
      return;
    }
    renumberNotesInDom();
    renderNotes();
    state.dirty = true;
    emitGranularOps();
    void persistSnapshot(true);
    if (typeof window.showToast === "function") window.showToast((t === "endnote" ? "Endnote" : "Footnote") + " inserted.", "success");
  }

  function updateNoteText(id, text) {
    if (state.readOnly) return;
    var el = editorRoot();
    if (!el) return;
    var sup = el.querySelector('.' + NOTE_REF_CLASS + '[data-note-id="' + id + '"]');
    if (sup) sup.setAttribute("data-note-text", String(text == null ? "" : text).slice(0, 10000));
    state.dirty = true;
    emitGranularOps();
    noteSaveQueue.scheduleWrite();
  }

  /** Flush a queued note write (unload/switch); true when a write was issued. */
  function flushNoteSaves() {
    return noteSaveQueue.flush();
  }

  function deleteNote(id) {
    if (state.readOnly) return;
    var el = editorRoot();
    if (!el) return;
    var sup = el.querySelector('.' + NOTE_REF_CLASS + '[data-note-id="' + id + '"]');
    if (sup && sup.parentNode) sup.parentNode.removeChild(sup);
    renumberNotesInDom();
    renderNotes();
    state.dirty = true;
    emitGranularOps();
    void persistSnapshot(true);
    if (typeof window.showToast === "function") window.showToast("Note deleted.", "success");
  }

  function jumpToNote(id) {
    var section = $(MODAL_ID + "-notes");
    if (!section) return;
    var item = section.querySelector('.plexiscribe-note-item[data-note-id="' + id + '"]');
    // A CSS @media rule cannot override a JS scroll behavior option. Fall
    // back to an instant jump for reduced-motion users.
    var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    if (item) item.scrollIntoView({ block: "center", behavior: behavior });
  }

  function jumpToReference(id) {
    var el = editorRoot();
    if (!el) return;
    var sup = el.querySelector('.' + NOTE_REF_CLASS + '[data-note-id="' + id + '"]');
    if (!sup) return;
    var sel = window.getSelection && window.getSelection();
    var range = document.createRange();
    range.selectNodeContents(sup);
    range.collapse(false);
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    sup.scrollIntoView({ block: "center", behavior: behavior });
    // Scrolling alone leaves focus on the jump button in the notes panel, so
    // the next Tab starts from the button rather than from the reference the
    // user just navigated to. Make the anchor programmatically focusable and
    // move focus to it without triggering a second scroll.
    if (typeof sup.setAttribute === "function") sup.setAttribute("tabindex", "-1");
    if (typeof sup.focus === "function") sup.focus({ preventScroll: true });
  }

  function renderNotes() {
    var wrap = $(MODAL_ID + "-editor-wrap");
    var el = editorRoot();
    if (!wrap || !el) return;
    var section = $(MODAL_ID + "-notes");
    if (!section) {
      section = document.createElement("div");
      section.id = MODAL_ID + "-notes";
      section.className = "plexiscribe-notes-section";
      wrap.appendChild(section);
    }
    var notes = collectNotesFromDom();
    section.innerHTML = buildNotesSectionHtml(notes);
    section.classList.toggle("hidden", notes.length === 0);

    section.querySelectorAll(".plexiscribe-note-item").forEach(function (item) {
      var id = item.getAttribute("data-note-id");
      var jump = item.querySelector(".plexiscribe-note-jump");
      var del = item.querySelector(".plexiscribe-note-delete");
      var body = item.querySelector(".plexiscribe-note-item-body");
      if (jump) jump.addEventListener("click", function () { jumpToReference(id); });
      if (del) del.addEventListener("click", function () { deleteNote(id); });
      if (body) {
        var syncBody = function () {
          updateNoteText(id, body.innerText != null ? body.innerText : body.textContent || "");
        };
        body.addEventListener("input", syncBody);
        body.addEventListener("blur", syncBody);
      }
    });

    wireNoteRefNavigation();
  }

  function wireNoteRefNavigation() {
    if (state.noteNavWired) return;
    var el = editorRoot();
    if (!el) return;
    state.noteNavWired = true;
    el.addEventListener("click", function (e) {
      var sup = e.target && e.target.closest ? e.target.closest("." + NOTE_REF_CLASS) : null;
      if (!sup || !el.contains(sup)) return;
      e.preventDefault();
      jumpToNote(sup.getAttribute("data-note-id"));
    });
  }

  function showNotes() {
    var el = editorRoot();
    if (!el) return;
    renderNotes();
    if (!collectNotesFromDom().length) {
      if (typeof window.showToast === "function") window.showToast("No footnotes or endnotes yet.", "info");
      return;
    }
    var section = $(MODAL_ID + "-notes");
    var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    if (section) section.scrollIntoView({ block: "start", behavior: behavior });
  }

  function navigateNotes(direction) {
    var el = editorRoot();
    if (!el) return;
    var refs = el.querySelectorAll("." + NOTE_REF_CLASS);
    if (!refs.length) {
      if (typeof window.showToast === "function") window.showToast("No footnotes or endnotes.", "info");
      return;
    }
    var sel = window.getSelection && window.getSelection();
    var idx = -1;
    if (sel && sel.rangeCount) {
      var node = sel.anchorNode;
      var cur = node && node.nodeType === 3 ? node.parentNode : node;
      while (cur && cur !== el) {
        if (cur.classList && cur.classList.contains(NOTE_REF_CLASS)) {
          idx = Array.prototype.indexOf.call(refs, cur);
          break;
        }
        cur = cur.parentNode;
      }
    }
    var target;
    if (idx === -1) {
      target = direction < 0 ? refs[refs.length - 1] : refs[0];
    } else {
      var ni = idx + direction;
      if (ni < 0) ni = 0;
      if (ni >= refs.length) ni = refs.length - 1;
      target = refs[ni];
    }
    if (!target) return;
    var range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    target.scrollIntoView({ block: "center", behavior: behavior });
    jumpToNote(target.getAttribute("data-note-id"));
  }


  return {
    wireTableContextMenu,
    openTableMenu,
    onTableMenuOutside,
    closeTableMenu,
    collectNotesFromDom,
    renumberNotesInDom,
    insertNoteRefAtCaret,
    insertNote,
    updateNoteText,
    flushNoteSaves,
    deleteNote,
    jumpToNote,
    jumpToReference,
    renderNotes,
    wireNoteRefNavigation,
    showNotes,
    navigateNotes,
  };
}
