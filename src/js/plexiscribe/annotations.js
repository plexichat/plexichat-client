// Extracted verbatim from plexiscribe.js (lines 1494-1766)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { diffText, renderTrackedHtml, acceptAll, rejectAll, toChangeRecords, listChanges, resolveChangeAt } from "../plexiscribe/track.js";
import { setToggleActive } from "./toolbar/a11y.js";
import { setReplyExpanded } from "./comment-reply-disclosure.js";
import { promptCommentText } from "./prompt-dialogs.js";
import { setPageRegionHidden } from "./header-footer-aria.js";
import {
  openCount as openCommentCount,
  visibleThreads as visibleCommentThreads,
  renderAnchors as renderCommentAnchors,
  setActiveAnchor as setActiveCommentAnchor,
  wireThreadKeyboardNav,
} from "./comment-nav.js";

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

  // Control that had focus when the change-review panel opened. The panel is
  // appended to <body>, far from the ribbon Review button that opens it, and
  // openChangeReview() moves focus onto the panel's Close control. Closing it
  // removed that focused node and stranded keyboard focus on <body>; remember
  // the opener so every dismissal path can hand focus back to it.
  var changeReviewOpener = null;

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
    var value = parts.length ? parts.join(" ") : JSON.stringify(text);
    // This CSS value is written verbatim into a <style> element in the print
    // window (printDocument -> document.write). JSON.stringify escapes quotes
    // and control characters but NOT '<', so a header loaded from a shared
    // artifact payload such as `</style><img src=x onerror=alert(1)>` would
    // close the <style> element and inject live markup (stored XSS).
    // HTML-significant characters are encoded as CSS hex escapes: they render
    // as the same visible text but can never terminate the <style> element.
    return value.replace(/</g, "\\3C ").replace(/>/g, "\\3E ").replace(/&/g, "\\26 ");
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
      header.className = "plexiscribe-page-header";
      setPageRegionHidden(header, true);
      container.appendChild(header);
    }
    if (!$(MODAL_ID + "-footer")) {
      var footer = document.createElement("div");
      footer.id = MODAL_ID + "-footer";
      footer.className = "plexiscribe-page-footer";
      setPageRegionHidden(footer, true);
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
      setPageRegionHidden(header, !state.headerText);
    }
    if (footer) {
      footer.textContent = renderFieldText(state.footerText);
      setPageRegionHidden(footer, !state.footerText);
    }
  }

  async function addComment() {
    if (state.readOnly || !state.editor || !state.editor.element) {
      if (typeof window.showToast === "function") window.showToast("This document is read-only.", "info");
      return;
    }
    // Anchor the comment to the current selection via a stable block id.
    var selection = window.getSelection && window.getSelection();
    var selectedText = selection && selection.toString ? selection.toString() : "";
    var blockId = null;
    if (selection && selection.anchorNode) {
      var node = selection.anchorNode.nodeType === 3 ? selection.anchorNode.parentNode : selection.anchorNode;
      var blockEl = node && node.closest ? node.closest("[data-block-id]") : null;
      blockId = blockEl ? blockEl.getAttribute("data-block-id") : null;
    }
    var body = await promptCommentText(selectedText.trim());
    if (body == null) return;
    var comment = {
      id: nextCommentId(),
      block_id: blockId,
      author_id: currentUserId(),
      author_name: currentUserName(),
      created_at: Date.now(),
      body: body,
      resolved: false,
      replies: [],
    };
    state.comments.push(comment);
    state.dirty = true;
    renderComments();
    void persistSnapshot(true);
    if (typeof window.showToast === "function") window.showToast("Comment added", "success");
  }

  function findComment(id) {
    for (var i = 0; i < state.comments.length; i++) {
      if (String(state.comments[i].id) === String(id)) return state.comments[i];
    }
    return null;
  }

  function replyToComment(id, body) {
    var comment = findComment(id);
    var text = String(body == null ? "" : body).trim().slice(0, 2000);
    if (!comment || !text) return false;
    if (!Array.isArray(comment.replies)) comment.replies = [];
    comment.replies.push({
      id: nextCommentId(),
      author_id: currentUserId(),
      author_name: currentUserName(),
      created_at: Date.now(),
      body: text,
    });
    // Sending a reply dismisses its own composer; clear the tracked
    // disclosure so the rebuilt list paints that trigger collapsed.
    state.openReplyId = null;
    state.dirty = true;
    renderComments();
    void persistSnapshot(true);
    return true;
  }

  function toggleResolved(id) {
    var comment = findComment(id);
    if (!comment) return false;
    comment.resolved = !comment.resolved;
    state.dirty = true;
    renderComments();
    void persistSnapshot(true);
    return comment.resolved;
  }

  function jumpToComment(id) {
    var comment = findComment(id);
    var el = editorRoot();
    if (!comment || !el || !comment.block_id) return false;
    var target = el.querySelector('[data-block-id="' + String(comment.block_id).replace(/["\\]/g, '\\$&') + '"]');
    if (!target) return false;
    if (typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "center" });
    target.classList.add("plexiscribe-comment-anchor");
    setActiveCommentAnchor(el, id);
    if (typeof target.focus === "function") target.focus();
    return true;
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

  function closeChangeReview() {
    var panel = document.getElementById("plexiscribe-change-review-panel");
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    var opener = changeReviewOpener;
    changeReviewOpener = null;
    // The Close / Accept all / Reject all controls live inside the panel, so
    // removing it drops keyboard focus to <body>. Restore focus to the control
    // that opened it, but never to a node that was detached or hidden meanwhile.
    if (opener && opener.isConnected !== false && typeof opener.focus === "function" &&
        opener.getAttribute("aria-hidden") !== "true" && !opener.closest("[inert]") &&
        !opener.closest("[hidden]")) {
      opener.focus();
    }
  }

  function resolveChange(index, accept) {
    var el = editorRoot();
    if (!el || !state.trackRecords || !state.trackRecords[index]) return false;
    el.innerHTML = resolveChangeAt(el.innerHTML, index, accept);
    state.trackRecords.splice(index, 1);
    state.dirty = true;
    void persistSnapshot(true);
    openChangeReview();
    return true;
  }

  function openChangeReview() {
    var wasOpen = !!document.getElementById("plexiscribe-change-review-panel");
    closeChangeReview();
    // Capture the opener before focus moves into the new panel. On a re-open
    // closeChangeReview() has just restored focus to the previous opener, so
    // the element focused here is still the real trigger (the ribbon button).
    var opener = document.activeElement;
    changeReviewOpener = (opener && opener !== document.body && opener !== document.documentElement)
      ? opener : null;
    var el = editorRoot();
    if (!el) return null;
    if (!Array.isArray(state.trackRecords) || !state.trackRecords.length) {
      state.trackRecords = listChanges(el.innerHTML).map(function (change) {
        return { type: change.type, text: change.text, author: change.author, ts: Date.now() };
      });
    }
    var panel = document.createElement("div");
    panel.id = "plexiscribe-change-review-panel";
    panel.className = "plexiscribe-change-review-panel";
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", "Track changes review");

    var head = document.createElement("div");
    head.className = "plexiscribe-review-head";
    var title = document.createElement("h3");
    var insertCount = state.trackRecords.filter(function (r) { return r.type === "insert"; }).length;
    var deleteCount = state.trackRecords.length - insertCount;
    title.textContent = "Track changes (" + state.trackRecords.length + ") · +" + insertCount + " added · −" + deleteCount + " removed";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "icon-btn";
    close.setAttribute("aria-label", "Close change review");
    close.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
    close.addEventListener("click", closeChangeReview);
    head.append(title, close);
    panel.appendChild(head);

    var list = document.createElement("div");
    list.className = "plexiscribe-review-list";
    if (!state.trackRecords.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscribe-review-empty";
      empty.textContent = "No tracked changes to review.";
      list.appendChild(empty);
    } else {
      state.trackRecords.forEach(function (record, index) {
        var row = document.createElement("div");
        row.className = "plexiscribe-review-row";
        var badge = document.createElement("span");
        badge.className = "plexiscribe-review-badge " + (record.type === "insert" ? "insert" : "delete");
        badge.textContent = record.type === "insert" ? "+" : "−";
        var body = document.createElement("span");
        body.className = "plexiscribe-review-text";
        body.textContent = (record.text || "").slice(0, 160) + " — " + (record.author || "unknown");
        var actions = document.createElement("div");
        actions.className = "plexiscribe-review-actions";
        var accept = document.createElement("button");
        accept.type = "button";
        accept.className = "plexiscribe-review-accept";
        accept.textContent = "Accept";
        accept.setAttribute("aria-label", "Accept change " + (index + 1));
        accept.addEventListener("click", function () { resolveChange(index, true); });
        var reject = document.createElement("button");
        reject.type = "button";
        reject.className = "plexiscribe-review-reject";
        reject.textContent = "Reject";
        reject.setAttribute("aria-label", "Reject change " + (index + 1));
        reject.addEventListener("click", function () { resolveChange(index, false); });
        actions.append(accept, reject);
        row.append(badge, body, actions);
        list.appendChild(row);
      });
    }
    panel.appendChild(list);

    var footer = document.createElement("div");
    footer.className = "plexiscribe-review-footer";
    var acceptAll = document.createElement("button");
    acceptAll.type = "button";
    acceptAll.className = "ribbon-btn";
    acceptAll.textContent = "Accept all";
    acceptAll.addEventListener("click", function () { acceptAllChanges(); closeChangeReview(); });
    var rejectAll = document.createElement("button");
    rejectAll.type = "button";
    rejectAll.className = "ribbon-btn";
    rejectAll.textContent = "Reject all";
    rejectAll.addEventListener("click", function () { rejectAllChanges(); closeChangeReview(); });
    footer.append(acceptAll, rejectAll);
    panel.appendChild(footer);
    document.body.appendChild(panel);
    // The ribbon "Review" button that opens this right-side panel lives
    // outside it in DOM order, so focus used to stay on the trigger and
    // keyboard users could neither reach the review rows nor dismiss the
    // panel without a long Tab tour. Land focus on the Close control when
    // the panel is first opened (not on accept/reject re-renders).
    if (!wasOpen && close && typeof close.focus === "function") close.focus();
    return panel;
  }

  function renderComments() {
    closeComments();
    var threads = visibleCommentThreads(state.comments, state.commentsFilter);
    var panel = document.createElement("div");
    panel.id = "plexiscribe-comments-panel";
    panel.className = "plexiscribe-comments-panel";
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", "Comments");
    var head = document.createElement("div");
    head.className = "plexiscribe-comments-head";
    var title = document.createElement("h3");
    title.textContent = "Comments (" + openCommentCount(state.comments) + " open / " + state.comments.length + ")";
    var controls = document.createElement("div");
    controls.className = "plexiscribe-comments-controls";
    var filter = document.createElement("select");
    filter.className = "plexiscribe-comments-filter";
    filter.setAttribute("aria-label", "Filter comments");
    [["all", "All threads"], ["open", "Open only"]].forEach(function (opt) {
      var option = document.createElement("option");
      option.value = opt[0];
      option.textContent = opt[1];
      if ((state.commentsFilter || "all") === opt[0]) option.selected = true;
      filter.appendChild(option);
    });
    filter.addEventListener("change", function () {
      state.commentsFilter = filter.value;
      renderComments();
    });
    var hint = document.createElement("span");
    hint.className = "plexiscribe-comments-hint";
    hint.textContent = "↑↓ navigate · Enter reply · S resolve · G go to text";
    controls.append(filter, hint);
    head.appendChild(controls);
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.title = "Close";
    closeBtn.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
    closeBtn.setAttribute("aria-label", "Close comments");
    closeBtn.addEventListener("click", closeComments);
    head.appendChild(title);
    head.appendChild(closeBtn);
    panel.appendChild(head);
    var list = document.createElement("div");
    list.className = "plexiscribe-comments-list";
    if (!threads.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscribe-comments-empty";
      empty.textContent = state.comments.length
        ? "No open comments — all threads are resolved."
        : "No comments yet. Use Comment in the ribbon to start a thread.";
      list.appendChild(empty);
    } else {
      threads.forEach(function (c) {
          var row = document.createElement("div");
          row.className = "plexiscribe-comment-thread" + (c.resolved ? " resolved" : "");
          row.setAttribute("data-comment-id", String(c.id));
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

        var replies = document.createElement("div");
        replies.className = "plexiscribe-comment-replies";
        (Array.isArray(c.replies) ? c.replies : []).forEach(function (reply) {
          var item = document.createElement("div");
          item.className = "plexiscribe-comment-reply";
          var author = document.createElement("span");
          author.className = "plexiscribe-comment-author";
          author.textContent = (reply.author_name || "User") + ": ";
          var text = document.createElement("span");
          text.textContent = reply.body || "";
          item.append(author, text);
          replies.appendChild(item);
        });
        if (replies.childNodes.length) row.appendChild(replies);

        var actions = document.createElement("div");
        actions.className = "plexiscribe-comment-actions";
        var resolve = document.createElement("button");
        resolve.type = "button";
        resolve.className = "plexiscribe-comment-resolve";
        resolve.textContent = c.resolved ? "Reopen" : "Resolve";
        resolve.addEventListener("click", function () { toggleResolved(c.id); });
        var jump = document.createElement("button");
        jump.type = "button";
        jump.className = "plexiscribe-comment-jump";
        jump.textContent = "Go to text";
        jump.addEventListener("click", function () { jumpToComment(c.id); });
        var replyBtn = document.createElement("button");
        replyBtn.type = "button";
        replyBtn.className = "plexiscribe-comment-reply-btn";
        replyBtn.textContent = "Reply";
        actions.append(resolve, jump, replyBtn);
        row.appendChild(actions);

        var composer = document.createElement("div");
        // Stable per-thread id so the trigger's aria-controls never points at
        // a detached composer after renderComments() rebuilds the list.
        var replyId = MODAL_ID + "-reply-" + String(c.id).replace(/[^A-Za-z0-9_-]/g, "_");
        composer.id = replyId;
        composer.className = "plexiscribe-comment-composer hidden";
        var input = document.createElement("textarea");
        input.rows = 2;
        input.className = "plexiscribe-comment-reply-input";
        input.setAttribute("aria-label", "Reply to " + (c.author_name || "comment"));
        var send = document.createElement("button");
        send.type = "button";
        send.className = "ribbon-btn";
        send.textContent = "Send reply";
        send.addEventListener("click", function () {
          if (replyToComment(c.id, input.value)) renderComments();
        });
        composer.append(input, send);
        // The list is rebuilt from state on filter/resolve/add/reply. Paint
        // the disclosure from the tracked open thread instead of the static
        // collapsed markup so an open composer survives those re-renders.
        var replyOpen = String(state.openReplyId ?? '') === String(c.id);
        setReplyExpanded(replyBtn, composer, replyOpen, replyId);
        replyBtn.addEventListener("click", function () {
          var willOpen = String(state.openReplyId ?? '') !== String(c.id);
          state.openReplyId = willOpen ? String(c.id) : null;
          setReplyExpanded(replyBtn, composer, willOpen, replyId);
          if (willOpen && typeof input.focus === "function") input.focus();
        });
        row.appendChild(composer);
        list.appendChild(row);
      });
    }
    panel.appendChild(list);
    document.body.appendChild(panel);

    // Persistent in-document anchors plus roving-tabindex keyboard navigation.
    renderCommentAnchors(editorRoot(), state.comments);
    wireThreadKeyboardNav(list, {
      onFocus: function (id) { setActiveCommentAnchor(editorRoot(), id); },
      onReply: function (id, row) {
        var btn = row.querySelector(".plexiscribe-comment-reply-btn");
        if (btn) btn.click();
      },
      onResolve: function (id) { toggleResolved(id); },
      onJump: function (id) { jumpToComment(id); },
    });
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
    openChangeReview,
    closeChangeReview,
    resolveChange,
    replyToComment,
    toggleResolved,
    jumpToComment,
    findComment,
  };
}