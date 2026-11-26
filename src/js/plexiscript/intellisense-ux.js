// IntelliSense UX layer: signature help, hover documentation, parameter hints
// and keyboard acceptance of completions. Pure data lives in docs.js,
// intellisense.js and param-hints.js.
import { setContent as setContentModule, getSelectionOffset as getSelectionOffsetModule, setCursorOffset as setCursorOffsetModule, focus as focusModule } from './editor.js';
import { suggestCompletions, expandSnippet } from './intellisense.js';
import { wordAt, hoverDocs, signatureHelp } from './docs.js';
import { findCallSite, renderSignature, formatSignatureLine } from './param-hints.js';

var COMPLETIONS_ID = 'plexiscript-ux-completions';
var SIGNATURE_ID = 'plexiscript-ux-signature';
var HOVER_ID = 'plexiscript-ux-hover';

/**
 * Edge-aware placement for the fixed IntelliSense overlays (completions,
 * signature help and hover docs all share positionNearCaret()).
 *
 * positionNearCaret() used to write
 *   left = Math.max(0, rect.left + 24)
 *   top  = Math.max(0, rect.top + 24)
 * unconditionally. That lower-only clamp kept an overlay on screen at the
 * top/left but did nothing at the right or bottom: a 20-item completion list
 * is several hundred pixels tall, so on a short viewport it ran below the
 * fold, and a wide signature/hover card near the right edge was cut off.
 * There was no upper bound and no flip on either axis.
 *
 * Keep the "just below and right of the editor's top-left corner" look when
 * it fits, flip above the anchor when that has room, and otherwise clamp the
 * overlay fully inside the viewport. Plain numbers in / plain numbers out so
 * the boundary cases are testable without constructing a DOM.
 *
 * @param {{left:number, top:number}} anchor - Editor's viewport rect origin.
 * @param {{width:number, height:number}} panel - Measured overlay size.
 * @param {{width:number, height:number}} viewport - Available viewport size.
 * @param {number} [gap=24] - Offset kept from the anchor in the common case.
 * @param {number} [margin=8] - Minimum inset from a viewport edge.
 * @returns {{left:number, top:number}}
 */
export function resolveNearCaretPosition(anchor, panel, viewport, gap = 24, margin = 8) {
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const aLeft = num(anchor?.left);
  const aTop = num(anchor?.top);
  const pWidth = num(panel?.width);
  const pHeight = num(panel?.height);
  const vWidth = num(viewport?.width);
  const vHeight = num(viewport?.height);
  const g = num(gap);
  const inset = Math.max(0, num(margin));

  // Horizontal: keep the old left = anchor.left + gap placement when it fits,
  // then clamp against the overlay's real width. The old code had no upper
  // bound, so a wide card near the right edge was cut off.
  const maxLeft = Math.max(inset, vWidth - pWidth - inset);
  const left = Math.min(Math.max(aLeft + g, inset), maxLeft);

  // Vertical: prefer below the anchor, flip above when that has room, and
  // clamp as a last resort so no part of the overlay is left off-screen.
  const maxTop = Math.max(inset, vHeight - pHeight - inset);
  const belowTop = aTop + g;
  if (Number.isFinite(belowTop) && belowTop + pHeight <= vHeight - inset) {
    return { left, top: belowTop };
  }
  const aboveTop = aTop - pHeight - g;
  if (Number.isFinite(aboveTop) && aboveTop >= inset) {
    return { left, top: Math.min(aboveTop, maxTop) };
  }
  return { left, top: Math.min(Math.max(belowTop, inset), maxTop) };
}

function popup(id, className) {
  var existing = document.getElementById(id);
  if (existing) existing.remove();
  var el = document.createElement('div');
  el.id = id;
  el.className = className;
  document.body.appendChild(el);
  return el;
}

function closeId(id) {
  var el = document.getElementById(id);
  if (el) el.remove();
}

export function createIntellisenseUX(ctx) {
  var state = ctx.state;
  var attachedDom = null;
  var activeIndex = 0;
  var currentSuggestions = [];
  var prefixStart = 0;
  var handlerInstalled = false;
  var hoverTimer = null;

  function content() {
    return typeof ctx.getContent === 'function' ? ctx.getContent() : '';
  }

  function cursor() {
    if (typeof ctx.getCursorPosition === 'function') return ctx.getCursorPosition();
    return { line: 1, ch: 1 };
  }

  function caretOffset() {
    var lines = content().split('\n');
    var pos = cursor();
    var line = Math.max(0, Math.min(lines.length - 1, (pos.line || 1) - 1));
    var offset = 0;
    for (var i = 0; i < line; i++) offset += lines[i].length + 1;
    return offset + Math.max(0, (pos.ch || 1) - 1);
  }

  function closeCompletions() {
    var host = state.editor && state.editor.dom;
    if (host) host.removeAttribute('aria-activedescendant');
    closeId(COMPLETIONS_ID);
    currentSuggestions = [];
    activeIndex = 0;
  }

  function closeSignature() { closeId(SIGNATURE_ID); }
  function closeHover() { closeId(HOVER_ID); }

  function closeAll() {
    closeCompletions();
    closeSignature();
    closeHover();
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
  }

  // The completion popup follows the combobox/listbox pattern: focus stays in
  // the editor, which owns aria-activedescendant, and every row is an option
  // with an explicit selected state. Without this, Arrow keys changed the
  // visual highlight while assistive tech announced nothing.
  function syncCompletionAria() {
    var el = document.getElementById(COMPLETIONS_ID);
    if (!el) return;
    var rows = el.querySelectorAll('.ps-ux-completion-item');
    rows.forEach(function (row, i) {
      row.setAttribute('aria-selected', i === activeIndex ? 'true' : 'false');
    });
    var host = state.editor && state.editor.dom;
    var active = rows[activeIndex];
    if (host && active && active.id) {
      host.setAttribute('aria-activedescendant', active.id);
    } else if (host) {
      host.removeAttribute('aria-activedescendant');
    }
  }

  /** Show completions with a documentation strip for the active item. */
  function showCompletions() {
    if (!state.editor || !state.editor.dom) return;
    var text = content();
    var offset = caretOffset();
    var before = text.slice(0, offset);
    var match = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
    var prefix = match ? match[1] : '';
    currentSuggestions = suggestCompletions(state.language, prefix, 20);
    if (!currentSuggestions.length) return;

    closeSignature();
    closeHover();
    activeIndex = 0;
    prefixStart = offset - prefix.length;

    var el = popup(COMPLETIONS_ID, 'plexiscript-overlay plexiscript-ux-completions');
    var list = document.createElement('div');
    list.id = COMPLETIONS_ID + '-list';
    list.className = 'ps-ux-completion-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Code completions');
    currentSuggestions.forEach(function (s, index) {
      var row = document.createElement('div');
      row.id = COMPLETIONS_ID + '-option-' + index;
      row.className = 'ps-ux-completion-item' + (index === activeIndex ? ' active' : '');
      row.setAttribute('data-index', String(index));
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', index === activeIndex ? 'true' : 'false');
      var label = document.createElement('span');
      label.className = 'ps-ux-completion-label';
      label.textContent = s.label;
      row.appendChild(label);
      row.addEventListener('mousedown', function (e) {
        e.preventDefault();
        accept(index);
      });
      row.addEventListener('mouseenter', function () { setActive(index); });
      list.appendChild(row);
    });
    el.appendChild(list);

    var detail = document.createElement('div');
    detail.className = 'ps-ux-completion-detail';
    el.appendChild(detail);
    positionNearCaret(el);
    updateDetail();
    syncCompletionAria();

    if (!handlerInstalled) {
      setTimeout(function () {
        document.addEventListener('keydown', onCompletionKeydown, true);
        handlerInstalled = true;
      }, 0);
    }
  }

  function setActive(index) {
    if (!currentSuggestions.length) return;
    activeIndex = (index + currentSuggestions.length) % currentSuggestions.length;
    var el = document.getElementById(COMPLETIONS_ID);
    if (!el) return;
    el.querySelectorAll('.ps-ux-completion-item').forEach(function (row, i) {
      row.classList.toggle('active', i === activeIndex);
    });
    syncCompletionAria();
    updateDetail();
  }

  function updateDetail() {
    var el = document.getElementById(COMPLETIONS_ID);
    if (!el) return;
    var detail = el.querySelector('.ps-ux-completion-detail');
    if (!detail) return;
    var s = currentSuggestions[activeIndex];
    if (!s) { detail.textContent = ''; return; }
    var doc = hoverDocs(state.language, s.insert ? s.label : s.label);
    var help = signatureHelp(state.language, s.label);
    detail.textContent = doc
      ? (help ? help.label + ' \n' : '') + doc.doc
      : (s.insert ? 'Snippet: ' + s.insert.replace(/\n/g, ' ') : 'Keyword');
  }

  /** Accept a completion by index (keyboard Enter/Tab or mouse). */
  function accept(index) {
    var s = currentSuggestions[index];
    if (!s) return false;
    var from = typeof getSelectionOffsetModule === 'function' ? getSelectionOffsetModule() : caretOffset();
    var start = Math.max(0, Math.min(from, prefixStart));
    var expanded = expandSnippet(s.insert || s.label);
    var old = content();
    var next = old.slice(0, start) + expanded.text + old.slice(from);
    setContentModule(next);
    onContentChanged(next);
    closeCompletions();
    focusModule();
    var caret = start + (expanded.final != null ? expanded.final : expanded.text.length);
    setCursorOffsetModule(caret);
    return true;
  }

  function onContentChanged(text) {
    if (typeof ctx.onLocalContentChange === 'function') ctx.onLocalContentChange(text);
  }

  function onCompletionKeydown(e) {
    if (!document.getElementById(COMPLETIONS_ID)) {
      if (handlerInstalled) {
        document.removeEventListener('keydown', onCompletionKeydown, true);
        handlerInstalled = false;
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIndex - 1);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      accept(activeIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCompletions();
    }
  }

  /** Show signature help for the call enclosing the caret. */
  function showSignatureHelp() {
    var text = content();
    var site = findCallSite(text, caretOffset());
    if (!site) return false;
    var help = signatureHelp(state.language, site.callee.split('.').pop());
    if (!help) return false;
    var view = renderSignature(help, site.argIndex);
    closeSignature();
    var el = popup(SIGNATURE_ID, 'plexiscript-overlay plexiscript-ux-signature');
    var line = document.createElement('div');
    line.className = 'ps-ux-signature-label';
    line.textContent = formatSignatureLine(view);
    el.appendChild(line);
    if (view.doc) {
      var doc = document.createElement('div');
      doc.className = 'ps-ux-signature-doc';
      doc.textContent = view.doc;
      el.appendChild(doc);
    }
    if (view.example) {
      var example = document.createElement('div');
      example.className = 'ps-ux-signature-example';
      example.textContent = view.example;
      el.appendChild(example);
    }
    positionNearCaret(el);
    return true;
  }

  /** Show hover documentation for the identifier under the caret. */
  function showHoverDocs() {
    var text = content();
    var at = wordAt(text, caretOffset());
    if (!at) return false;
    var doc = hoverDocs(state.language, at.word);
    if (!doc) return false;
    closeHover();
    var el = popup(HOVER_ID, 'plexiscript-overlay plexiscript-ux-hover');
    var sig = document.createElement('div');
    sig.className = 'ps-ux-hover-signature';
    sig.textContent = signatureHelp(state.language, at.word)
      ? signatureHelp(state.language, at.word).label
      : at.word;
    el.appendChild(sig);
    var body = document.createElement('div');
    body.className = 'ps-ux-hover-doc';
    body.textContent = doc.doc;
    el.appendChild(body);
    if (doc.example) {
      var example = document.createElement('div');
      example.className = 'ps-ux-hover-example';
      example.textContent = doc.example;
      el.appendChild(example);
    }
    positionNearCaret(el);
    return true;
  }

  function positionNearCaret(el) {
    if (!state.editor || !state.editor.dom || !el.getBoundingClientRect) return;
    var rect = state.editor.dom.getBoundingClientRect();
    var pos = resolveNearCaretPosition(
      { left: rect.left, top: rect.top },
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    el.style.left = pos.left + 'px';
    el.style.top = pos.top + 'px';
  }

  /** Attach keyboard/mouse triggers to an editor DOM node. */
  function attach(dom) {
    if (dom) attachedDom = dom;
    if (!attachedDom || attachedDom.__psUxAttached) return;
    attachedDom.__psUxAttached = true;
    attachedDom.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === ' ' || e.code === 'Space')) {
        e.preventDefault();
        showCompletions();
      } else if (e.key === '(') {
        setTimeout(showSignatureHelp, 0);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'i' && e.shiftKey) {
        e.preventDefault();
        showHoverDocs();
      } else if (e.key === 'Escape') {
        closeAll();
      }
    });
    attachedDom.addEventListener('mousemove', function () {
      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function () {
        if (!document.getElementById(COMPLETIONS_ID)) showHoverDocs();
      }, 350);
    });
  }

  function destroy() {
    closeAll();
    if (handlerInstalled) {
      document.removeEventListener('keydown', onCompletionKeydown, true);
      handlerInstalled = false;
    }
    if (attachedDom) attachedDom.__psUxAttached = false;
    attachedDom = null;
  }

  return {
    attach,
    showCompletions,
    showSignatureHelp,
    showHoverDocs,
    setActive,
    accept,
    closeAll,
    destroy,
  };
}

export default { createIntellisenseUX };
