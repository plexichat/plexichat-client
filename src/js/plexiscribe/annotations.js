// Extracted verbatim from plexiscribe.js (lines 1494-1766)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { diffText, renderTrackedHtml, acceptAll, rejectAll, toChangeRecords } from "../plexiscribe/track.js";
import { setToggleActive } from "./toolbar/a11y.js";

export function createAnnotations(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function currentUserId(...a) { return ctx.currentUserId(...a); }
  function currentUserName(...a) { return ctx.currentUserName(...a); }
  function persistSnapshot(...a) { return ctx.persistSnapshot(...a); }
  function formatTimestamp(...a) { return ctx.formatTimestamp(...a); }

  // ---- Comments & tracked changes ---------------------------------------

  function nextCommentId() {
    return "cmt-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function loadCommentsFromPayload(artifact) {
    var pl = artifact && artifact.payload;
    state.comments = (pl && Array.isArray(pl.comments)) ? pl.comments.slice(0, 5000) : [];
  }

  function loadHeaderFooterFromPayload(artifact) {
    var pl = artifact && artifact.payload;
    state.headerText = (pl && typeof pl.header === "string") ? pl.header.slice(0, 2000) : "";
    state.footerText = (pl && typeof pl.footer === "string") ? pl.footer.slice(0, 2000) : "";
  }

  function getHeaderFooter() {
    return { header: state.headerText || "", footer: state.footerText || "" };
  }

  // Replace {PAGE}/{PAGES} fields with on-screen page numbers.
  function renderFieldText(text) {
    return String(text == null ? "" : text)
      .replace(/\{PAGE\}/g, String(state.currentPage || 1))
      .replace(/\{PAGES\}/g, String(state.pageCount || 1));
  }

  // Build a CSS `content:` value list mapping {PAGE} -> counter(page) and
  // {PAGES} -> counter(pages) for @page margin boxes (real page numbering).
  function cssContentFor(text) {
    if (!text) return null;
    var parts = [];
    var re = /\{PAGE\}|\{PAGES\}/g;
    var last = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parts.push(JSON.stringify(text.slice(last, m.index)));
      parts.push(m[0] === "{PAGE}" ? "counter(page)" : "counter(pages)");
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push(JSON.stringify(text.slice(last)));
    return parts.length ? parts.join(" ") : JSON.stringify(text);
  }

  function setHeaderFooter(header, footer) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    state.headerText = String(header == null ? "" : header).slice(0, 2000);
    state.footerText = String(footer == null ? "" : footer).slice(0, 2000);
    renderHeaderFooter();
    state.dirty = true;
    void persistSnapshot(true);
    if (typeof window.showToast === "function") window.showToast("Header & footer saved.", "success");
  }

  function ensureHeaderFooterEls(container) {
    if (!$(MODAL_ID + "-header")) {
      var header = document.createElement("div");
      header.id = MODAL_ID + "-header";
      header.className = "plexiscribe-page-header hidden";
      header.setAttribute("aria-hidden", "true");
      container.appendChild(header);
    }
    if (!$(MODAL_ID + "-footer")) {
      var footer = document.createElement("div");
      footer.id = MODAL_ID + "-footer";
      footer.className = "plexiscribe-page-footer hidden";
      footer.setAttribute("aria-hidden", "true");
      container.appendChild(footer);
    }
  }

  function renderHeaderFooter() {
    var container = document.querySelector(".plexiscribe-page-container");
    if (!container) return;
    ensureHeaderFooterEls(container);
    var header = $(MODAL_ID + "-header");
    var footer = $(MODAL_ID + "-footer");
    if (header) {
      header.textContent = renderFieldText(state.headerText);
      header.classList.toggle("hidden", !state.headerText);
    }
    if (footer) {
      footer.textContent = renderFieldText(state.footerText);
      footer.classList.toggle("hidden", !state.footerText);
    }
  }

  function addComment() {
    if (state.readOnly || !state.editor || !state.editor.element) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    var text = typeof window.prompt === "function" ? window.prompt("Comment text:") : null;
    if (text == null) return;
    var body = String(text).slice(0, 2000);
    if (!body.trim()) return;
    // Anchor the comment to the current selection via a stable block id.
    var selection = window.getSelection && window.getSelection();
    var blockId = null;
    if (selection && selection.anchorNode) {
      var node = selection.anchorNode.nodeType === 3 ? selection.anchorNode.parentNode : selection.anchorNode;
      var blockEl = node && node.closest ? node.closest("[data-block-id]") : null;
      blockId = blockEl ? blockEl.getAttribute("data-block-id") : null;
    }
    var comment = {
      id: nextCommentId(),
      block_id: blockId,
      author_id: currentUserId(),
      author_name: currentUserName(),
      created_at: Date.now(),
      body: body,
      resolved: false,
    };
    state.comments.push(comment);
    state.dirty = true;
    renderComments();
    void persistSnapshot(true);
    if (typeof window.showToast === "function") window.showToast("Comment added", "success");
  }

  function editorRoot() {
    return state.editor && state.editor.element ? state.editor.element : null;
  }

  // Snapshot each block's text so later edits can be diffed into tracked
  // markup. Keyed by the block's stable data-block-id.
  function snapshotTrackBaseline() {
    var el = editorRoot();
    if (!el) return;
    var map = {};
    el.querySelectorAll("[data-block-id]").forEach(function (block) {
      var id = block.getAttribute("data-block-id");
      if (id) map[id] = block.textContent || "";
    });
    state.trackBaseline = map;
  }

  // Diff the live document against the captured baseline and render <ins>/<del>
  // markers into each changed block. Returns the number of change records.
  function renderTrackedChanges() {
    var el = editorRoot();
    if (!el || !state.trackBaseline) return 0;
    var author = currentUserName();
    var records = [];
    el.querySelectorAll("[data-block-id]").forEach(function (block) {
      var id = block.getAttribute("data-block-id");
      if (!id) return;
      var oldText = state.trackBaseline[id] != null ? state.trackBaseline[id] : "";
      var newText = block.textContent || "";
      if (oldText === newText) return;
      var ops = diffText(oldText, newText);
      records = records.concat(toChangeRecords(ops, author));
      block.innerHTML = renderTrackedHtml(oldText, ops, author);
    });
    state.trackRecords = records;
    state.trackBaseline = null;
    state.dirty = true;
    return records.length;
  }

  function setTrackButtonActive(active) {
    setToggleActive(document.querySelector('[data-action="track-changes"]'), active);
  }

  function toggleTrackChanges() {
    if (state.readOnly) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    if (state.trackChanges) {
      // Turning OFF: resolve the baseline into tracked markup for review.
      var count = renderTrackedChanges();
      state.trackChanges = false;
      setTrackButtonActive(false);
      if (typeof window.showToast === "function") {
        window.showToast(count ? ("Tracked " + count + " change(s). Use Accept All or Reject All to resolve.") : "No changes detected.", "info");
      }
    } else {
      snapshotTrackBaseline();
      state.trackChanges = true;
      setTrackButtonActive(true);
      if (typeof window.showToast === "function") {
        window.showToast("Track changes on — edits are being tracked. Toggle off to review.", "info");
      }
    }
  }

  function resolveTrackedChanges(accept) {
    if (state.readOnly) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    var el = editorRoot();
    if (!el) return;
    var resolved = accept ? acceptAll(el.innerHTML) : rejectAll(el.innerHTML);
    el.innerHTML = resolved;
    state.trackRecords = [];
    state.dirty = true;
    void persistSnapshot(true);
    if (typeof window.showToast === "function") {
      window.showToast(accept ? "All changes accepted." : "All changes rejected.", "success");
    }
  }

  function acceptAllChanges() {
    resolveTrackedChanges(true);
  }

  function rejectAllChanges() {
    resolveTrackedChanges(false);
  }

  function renderComments() {
    closeComments();
    var panel = document.createElement("div");
    panel.id = "plexiscribe-comments-panel";
    panel.className = "plexiscribe-comments-panel";
    var head = document.createElement("div");
    head.className = "plexiscribe-comments-head";
    var title = document.createElement("h4");
    title.textContent = "Comments (" + state.comments.length + ")";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.title = "Close";
    closeBtn.innerHTML = '<i class="ph ph-x"></i>';
    closeBtn.addEventListener("click", closeComments);
    head.appendChild(title);
    head.appendChild(closeBtn);
    panel.appendChild(head);
    var list = document.createElement("div");
    list.className = "plexiscribe-comments-list";
    if (!state.comments.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscribe-comments-empty";
      empty.textContent = "No comments yet.";
      list.appendChild(empty);
    } else {
      state.comments.slice().reverse().forEach(function (c) {
        var row = document.createElement("div");
        row.className = "plexiscribe-comment-row";
        var meta = document.createElement("div");
        meta.className = "plexiscribe-comment-meta";
        var who = document.createElement("span");
        who.className = "plexiscribe-comment-author";
        who.textContent = (c.author_name || "User") + " ";
        var when = document.createElement("span");
        when.className = "plexiscribe-comment-time";
        when.textContent = formatTimestamp(c.created_at);
        meta.appendChild(who);
        meta.appendChild(when);
        var body = document.createElement("p");
        body.className = "plexiscribe-comment-body";
        body.textContent = c.body || "";
        row.appendChild(meta);
        row.appendChild(body);
        list.appendChild(row);
      });
    }
    panel.appendChild(list);
    document.body.appendChild(panel);
  }

  function closeComments() {
    var panel = document.getElementById("plexiscribe-comments-panel");
    if (panel) panel.remove();
  }


  return {
    nextCommentId,
    loadCommentsFromPayload,
    loadHeaderFooterFromPayload,
    getHeaderFooter,
    renderFieldText,
    cssContentFor,
    setHeaderFooter,
    ensureHeaderFooterEls,
    renderHeaderFooter,
    addComment,
    editorRoot,
    snapshotTrackBaseline,
    renderTrackedChanges,
    setTrackButtonActive,
    toggleTrackChanges,
    resolveTrackedChanges,
    acceptAllChanges,
    rejectAllChanges,
    renderComments,
    closeComments,
  };
}
