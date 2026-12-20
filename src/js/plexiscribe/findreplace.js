// Find & Replace with live match highlighting, an X-of-Y counter, match
// options, and safe text-node based replacement.
import { confirmReplaceAll } from './find-confirm.js';

export function createFindReplace(ctx) {
  const MODAL_ID = ctx.MODAL_ID;
  const state = ctx.state;
  function $(...a) { return ctx.$(...a); }
  function updateWordCount(...a) { return ctx.updateWordCount(...a); }
  function updateStatusBar(...a) { return ctx.updateStatusBar(...a); }

  var findBarVisible = false;
  var findBarEl = null;
  var highlightRanges = [];
  var matches = [];       // { mark, text }
  var currentIndex = -1;
  var options = { matchCase: false, wholeWord: false };

  function editorElement() {
    return state.editor && state.editor.element ? state.editor.element : null;
  }

  function setOption(name, value) {
    if (!(name in options)) return options;
    options[name] = !!value;
    var btn = document.getElementById(MODAL_ID + '-find-' + name);
    if (btn) btn.setAttribute('aria-pressed', options[name] ? 'true' : 'false');
    var input = $(MODAL_ID + '-find-input');
    if (input && input.value) highlightMatches(input.value);
    return options;
  }

  function countLabel() {
    return matches.length ? (currentIndex + 1) + ' / ' + matches.length : '0 / 0';
  }

  function updateCount() {
    var countEl = $(MODAL_ID + '-find-count');
    if (countEl) {
      // This counter is a polite live region retained for the whole session:
      // the find bar element survives close/reopen, and updateCount() runs on
      // every highlight, next/prev and replace (highlightMatches even calls it
      // twice per pass through setActive). Assigning identical text still
      // replaces the region's text node, so an unchanged count would be
      // re-announced (WCAG 4.1.3). Gate both writes on a real change.
      var text = countLabel();
      if (countEl.textContent !== text) countEl.textContent = text;
      var label = matches.length + ' matches';
      if (countEl.getAttribute('aria-label') !== label) {
        countEl.setAttribute('aria-label', label);
      }
    }
  }

  function openFindReplace(replaceMode) {
    if (findBarVisible) {
      closeFindReplace();
      return;
    }
    findBarVisible = true;
    var container = $(MODAL_ID + '-editor-wrap');
    if (!container || !container.parentNode) return;
    if (!findBarEl) {
      findBarEl = document.createElement('div');
      findBarEl.className = 'plexiscribe-findbar';
      findBarEl.id = MODAL_ID + '-findbar';
      findBarEl.innerHTML =
        '<input type="text" id="' + MODAL_ID + '-find-input" placeholder="Find..." aria-label="Find" />' +
        '<input type="text" id="' + MODAL_ID + '-replace-input" placeholder="Replace..." aria-label="Replace with" />' +
        '<button type="button" id="' + MODAL_ID + '-find-matchCase" class="find-option" title="Match case" aria-label="Match case" aria-pressed="false">Aa</button>' +
        '<button type="button" id="' + MODAL_ID + '-find-wholeWord" class="find-option" title="Whole word" aria-label="Whole word" aria-pressed="false">ab|</button>' +
        '<span class="find-count" id="' + MODAL_ID + '-find-count" role="status" aria-live="polite" aria-atomic="true">0 / 0</span>' +
        '<button type="button" id="' + MODAL_ID + '-find-prev" aria-label="Previous match" title="Previous match"><i class="ph ph-arrow-up" aria-hidden="true"></i></button>' +
        '<button type="button" id="' + MODAL_ID + '-find-next" aria-label="Next match" title="Next match"><i class="ph ph-arrow-down" aria-hidden="true"></i></button>' +
        '<button type="button" id="' + MODAL_ID + '-find-replace">Replace</button>' +
        '<button type="button" id="' + MODAL_ID + '-find-replace-all">Replace All</button>' +
        '<button type="button" id="' + MODAL_ID + '-find-close" aria-label="Close find bar" title="Close find bar"><i class="ph ph-x" aria-hidden="true"></i></button>';
    }
    var repInput = $(MODAL_ID + '-replace-input');
    var repBtn = $(MODAL_ID + '-find-replace');
    var repAllBtn = $(MODAL_ID + '-find-replace-all');
    var showReplace = replaceMode === true;
    [repInput, repBtn, repAllBtn].forEach(function (el) {
      if (el) el.style.display = showReplace ? '' : 'none';
    });
    if (!findBarEl.parentNode) container.parentNode.insertBefore(findBarEl, container);
    findBarEl.classList.remove('hidden');
    setOption('matchCase', options.matchCase);
    setOption('wholeWord', options.wholeWord);
    updateCount();
    setTimeout(function () {
      var input = $(MODAL_ID + '-find-input');
      if (input) { input.focus(); input.select(); }
    }, 50);
    wireFindBar();
  }

  function closeFindReplace() {
    if (findBarEl && findBarEl.parentNode) findBarEl.classList.add('hidden');
    findBarVisible = false;
    clearHighlights();
    if (state.editor) state.editor.element.focus();
  }

  function wireFindBar() {
    var input = $(MODAL_ID + '-find-input');
    var replaceInput = $(MODAL_ID + '-replace-input');
    var prevBtn = $(MODAL_ID + '-find-prev');
    var nextBtn = $(MODAL_ID + '-find-next');
    var replaceBtn = $(MODAL_ID + '-find-replace');
    var replaceAllBtn = $(MODAL_ID + '-find-replace-all');
    var closeBtn = $(MODAL_ID + '-find-close');
    if (!input) return;

    var timer = null;
    input.addEventListener('input', function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        highlightMatches(input.value);
        updateCount();
      }, 80);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); findNext(input.value, e.shiftKey ? -1 : 1); }
    });
    if (prevBtn) prevBtn.addEventListener('click', function () { findNext(input.value, -1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { findNext(input.value, 1); });
    if (replaceBtn && replaceInput) {
      replaceBtn.addEventListener('click', function () { replaceNext(input.value, replaceInput.value); });
    }
    if (replaceAllBtn && replaceInput) {
      replaceAllBtn.addEventListener('click', function () { void requestReplaceAll(input.value, replaceInput.value); });
    }
    if (closeBtn) closeBtn.addEventListener('click', closeFindReplace);
    var caseBtn = $(MODAL_ID + '-find-matchCase');
    if (caseBtn) caseBtn.addEventListener('click', function () { setOption('matchCase', !options.matchCase); });
    var wordBtn = $(MODAL_ID + '-find-wholeWord');
    if (wordBtn) wordBtn.addEventListener('click', function () { setOption('wholeWord', !options.wholeWord); });
  }

  function textNodes(root) {
    var out = [];
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      if (node.parentElement && /^(SCRIPT|STYLE)$/i.test(node.parentElement.tagName)) continue;
      if (node.parentElement && node.parentElement.classList.contains('plexiscribe-find-highlight')) continue;
      if (node.textContent) out.push(node);
    }
    return out;
  }

  function matchesInText(text, query) {
    var hay = options.matchCase ? text : text.toLowerCase();
    var needle = options.matchCase ? query : query.toLowerCase();
    var found = [];
    var idx = 0;
    while (needle && (idx = hay.indexOf(needle, idx)) !== -1) {
      var end = idx + needle.length;
      if (options.wholeWord) {
        var before = idx > 0 ? hay[idx - 1] : '';
        var after = end < hay.length ? hay[end] : '';
        if (/\w/.test(before) || /\w/.test(after)) { idx = end; continue; }
      }
      found.push({ start: idx, end: end });
      idx = end;
    }
    return found;
  }

  /** Highlight every match in the document; returns the total match count. */
  function highlightMatches(query) {
    clearHighlights();
    var root = editorElement();
    if (!root || !query) { updateCount(); return 0; }
    var ranges = [];
    textNodes(root).forEach(function (node) {
      matchesInText(node.textContent || '', query).forEach(function (range) {
        ranges.push({ node: node, start: range.start, end: range.end });
      });
    });
    // Wrap from the end of each node so earlier offsets stay valid.
    var byNode = [];
    ranges.forEach(function (range) {
      var entry = byNode.find(function (item) { return item.node === range.node; });
      if (!entry) { entry = { node: range.node, ranges: [] }; byNode.push(entry); }
      entry.ranges.push(range);
    });
    byNode.forEach(function (entry) {
      var text = entry.node.textContent;
      var fragment = document.createDocumentFragment();
      var cursor = 0;
      entry.ranges.forEach(function (range) {
        if (range.start > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, range.start)));
        var mark = document.createElement('mark');
        mark.className = 'plexiscribe-find-highlight';
        mark.textContent = text.slice(range.start, range.end);
        fragment.appendChild(mark);
        cursor = range.end;
      });
      if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
      entry.node.parentNode.replaceChild(fragment, entry.node);
    });
    matches = root.querySelectorAll('mark.plexiscribe-find-highlight');
    highlightRanges = ranges;
    currentIndex = matches.length ? 0 : -1;
    setActive(0);
    updateCount();
    return matches.length;
  }

  function clearHighlights() {
    var root = editorElement();
    if (root) {
      root.querySelectorAll('mark.plexiscribe-find-highlight').forEach(function (mark) {
        var parent = mark.parentNode;
        if (parent) {
          parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
          parent.normalize();
        }
      });
    }
    matches = [];
    highlightRanges = [];
    currentIndex = -1;
  }

  function setActive(index) {
    if (!matches.length) return;
    currentIndex = (index + matches.length) % matches.length;
    matches.forEach(function (mark, i) { mark.classList.toggle('active', i === currentIndex); });
    var active = matches[currentIndex];
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' });
    }
    var sel = window.getSelection && window.getSelection();
    if (sel && active) {
      try {
        var range = document.createRange();
        range.selectNodeContents(active);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch { /* selection unsupported in this host */ }
    }
    updateCount();
  }

  function findNext(query, dir) {
    var input = $(MODAL_ID + '-find-input');
    var q = query != null ? query : (input ? input.value : '');
    if (!q) return null;
    if (!matches.length || currentIndex < 0) highlightMatches(q);
    if (!matches.length) return null;
    setActive(currentIndex + (dir >= 0 ? 1 : -1));
    return matches[currentIndex];
  }

  function replaceNext(query, replacement) {
    var input = $(MODAL_ID + '-find-input');
    var q = query != null ? query : (input ? input.value : '');
    if (!q) return false;
    if (!matches.length) highlightMatches(q);
    if (!matches.length) return false;
    var active = matches[currentIndex];
    if (active) {
      active.textContent = replacement;
      updateWordCount();
      updateStatusBar();
      highlightMatches(q);
      return true;
    }
    return false;
  }

  function replaceAll(query, replacement) {
    var root = editorElement();
    var input = $(MODAL_ID + '-find-input');
    var q = query != null ? query : (input ? input.value : '');
    if (!root || !q) return 0;
    if (!matches.length) highlightMatches(q);
    var count = matches.length;
    matches.forEach(function (mark) { mark.textContent = replacement; });
    clearHighlights();
    updateWordCount();
    updateStatusBar();
    if (input) input.value = '';
    updateCount();
    return count;
  }

  /** Replace all matches only after an explicit confirmation dialog. */
  async function requestReplaceAll(query, replacement) {
    var input = $(MODAL_ID + '-find-input');
    var repInput = $(MODAL_ID + '-replace-input');
    var q = query != null ? query : (input ? input.value : '');
    var r = replacement != null ? replacement : (repInput ? repInput.value : '');
    if (!q) return 0;
    if (!matches.length) highlightMatches(q);
    var count = matches.length;
    if (!count) return 0;
    var confirmed = await confirmReplaceAll(count, r);
    if (!confirmed) return 0;
    return replaceAll(q, r);
  }

  function escapeRegExp(str) {
    return String(str == null ? '' : str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  return {
    findBarVisible,
    findBarEl,
    openFindReplace,
    closeFindReplace,
    wireFindBar,
    get highlightRanges() { return highlightRanges; },
    highlightMatches,
    clearHighlights,
    findNext,
    setActive,
    selectRange: function (start, end) {
      var range = document.createRange();
      var root = editorElement();
      if (!root) return;
      var node = root.firstChild;
      if (!node) return;
      range.setStart(node, Math.max(0, start));
      range.setEnd(node, Math.max(start, end));
      var sel = window.getSelection && window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    },
    replaceNext,
    replaceAll,
    requestReplaceAll,
    setOption,
    getOptions: function () { return Object.assign({}, options); },
    escapeRegExp,
  };
}
