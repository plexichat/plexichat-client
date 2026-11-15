// Extracted verbatim from plexiscribe.js (lines 433-682)
// by W3-RFB refactor. Behavior-preserving: cross-section references
// resolve late through `ctx` so initialization order never matters.
import { replaceSelectionText } from "../plexiscribe/format.js";

export function createFindReplace(ctx) {
  // Late-bound delegates to the owning manager's shared closures.
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function updateWordCount(...a) { return ctx.updateWordCount(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }

  // ---- Find & Replace ----

  var findBarVisible = false;
  var findBarEl = null;

  function openFindReplace(replaceMode) {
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
    var repInput = $(MODAL_ID + "-replace-input");
    var repBtn = $(MODAL_ID + "-find-replace");
    var repAllBtn = $(MODAL_ID + "-find-replace-all");
    var showReplace = replaceMode === true;
    [repInput, repBtn, repAllBtn].forEach(function (el) {
        if (el) el.style.display = showReplace ? "" : "none";
    });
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

    // highlightMatches() re-marks the document; coalesce keystrokes so a fast
    // typist does not trigger one full highlight pass per character.
    var inputTimer = null;
    input.addEventListener("input", function () {
      if (inputTimer) clearTimeout(inputTimer);
      inputTimer = setTimeout(function () {
        inputTimer = null;
        newInput();
      }, 80);
    });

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


  return {
    findBarVisible,
    findBarEl,
    openFindReplace,
    closeFindReplace,
    wireFindBar,
    highlightRanges,
    highlightMatches,
    clearHighlights,
    findNext,
    selectRange,
    replaceNext,
    replaceAll,
    escapeRegExp,
  };
}
