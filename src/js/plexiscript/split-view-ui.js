// Split editor view: two side-by-side panes with mirrored scrolling, click/key
// focus management and closeable panes. Pane 1 hosts the primary singleton
// editor; pane 2 hosts an independent CodeMirror view built here so this module
// is self-contained and does not require changes to the shared editor adapter.
import { setTogglePressed } from './toggle-aria.js';
import { createScrollSyncCoalescer } from './scroll-sync-coalescer.js';
import { EditorState, Compartment, Transaction } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  drawSelection,
} from '@codemirror/view';
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
  indentOnInput,
} from '@codemirror/language';
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';

import {
  MAX_PANES,
  initialSplitState,
  canAddPane,
  canClosePane,
  addPane,
  closePane as closePaneModel,
  setActivePane as setActivePaneModel,
  swapPanes as swapPanesModel,
  setPaneFile,
  activePane,
  setScrollSync as setScrollSyncModel,
  neighborPaneId,
  paneFlex,
  syncScrollTop,
  shouldIgnoreScrollEvent,
} from './split-panes.js';

/** Build a standalone, editable CodeMirror view for the secondary pane. */
function createSecondaryEditor(container, options) {
  options = options || {};
  if (container) container.innerHTML = '';
  var langCompartment = new Compartment();
  var changeCallbacks = [];
  var ignore = false;

  var theme = EditorView.theme({
    '&': {
      backgroundColor: 'var(--plexiscript-bg, #0b0f19)',
      color: 'var(--plexiscript-fg, #e6e6e6)',
      height: '100%',
      fontSize: 'var(--plexiscript-font-size, 14px)',
    },
    '.cm-content': {
      caretColor: 'var(--plexiscript-accent, #6366f1)',
      fontFamily: "'Fira Code', Consolas, monospace",
      lineHeight: '1.5',
      padding: '8px 0',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--plexiscript-bg, #0b0f19)',
      color: '#888',
      borderRight: '1px solid #313244',
    },
    // Match the primary editor: keep a visible, theme-aware keyboard focus
    // ring on the CodeMirror host (the .cm-content focus target is outline:none).
    '&.cm-focused': {
      outline: '2px solid var(--ring, var(--accent, #6366f1))',
      outlineOffset: '-2px',
    },
  });

  var view = new EditorView({
    state: EditorState.create({
      doc: options.content || '',
      extensions: [
        theme,
        lineNumbers(),
        highlightActiveLine(),
        bracketMatching(),
        indentOnInput(),
        drawSelection(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        history(),
        langCompartment.of(options.language === 'javascript' ? javascript() : []),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of(function (update) {
          if (!update.docChanged || ignore) return;
          var text = update.state.doc.toString();
          for (var i = 0; i < changeCallbacks.length; i++) {
            try { changeCallbacks[i](text); } catch {}
          }
        }),
      ],
    }),
    parent: container,
  });
  view.dom.classList.add('plexiscript-editor');
  view.dom.style.setProperty('--plexiscript-font-size', (options.fontSize || 14) + 'px');

  return {
    view: view,
    dom: view.dom,
    scrollDOM: view.scrollDOM,
    getContent: function () { return view.state.doc.toString(); },
    setContent: function (text) {
      text = text == null ? '' : String(text);
      if (text === view.state.doc.toString()) return;
      ignore = true;
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          annotations: [Transaction.addToHistory.of(false)],
        });
      } finally {
        ignore = false;
      }
    },
    onChange: function (cb) { if (typeof cb === 'function') changeCallbacks.push(cb); },
    focus: function () { view.focus(); },
    destroy: function () {
      changeCallbacks = [];
      try { view.destroy(); } catch {}
    },
  };
}

export function createSplitViewUI(ctx) {
  var MODAL_ID = ctx.MODAL_ID;
  var state = ctx.state;
  function $(...a) { return ctx.$(...a); }

  var model = null;
  var container = null;
  var splitRoot = null;
  var secondary = null;
  var scrollListeners = [];
  var lastDrivenPaneId = null;
  var syncFrame = null;
  var scheduleMirror = createScrollSyncCoalescer(mirror);

  function isSplit() {
    return !!(model && model.panes.length === MAX_PANES);
  }

  function fileById(id) {
    return (state.files || []).find(function (f) { return f.id === id; }) || null;
  }

  function activeFileId() {
    return state.activeFileId || ((state.files || [])[0] && state.files[0].id);
  }

  function currentLabel(fileId) {
    var f = fileById(fileId);
    return f ? f.name : 'untitled';
  }

  function ensureModel() {
    if (!model) model = initialSplitState(activeFileId(), currentLabel(activeFileId()));
    return model;
  }

  function primaryScrollDOM() {
    return state.editor && state.editor.scrollDOM ? state.editor.scrollDOM : null;
  }

  function updateSplitButton() {
    var btn = $(MODAL_ID + '-split');
    if (btn) {
      btn.classList.toggle('active', isSplit());
      setTogglePressed(btn, isSplit());
      btn.title = isSplit() ? 'Close split view' : 'Split editor';
    }
  }

  function buildPaneElement(pane, index) {
    var paneEl = document.createElement('div');
    paneEl.className = 'plexiscript-split-pane' + (pane.id === model.activeId ? ' active' : '');
    paneEl.setAttribute('data-pane-id', pane.id);
    paneEl.style.flex = paneFlex(index, model.panes.length);

    var head = document.createElement('div');
    head.className = 'plexiscript-split-pane-head';
    var label = document.createElement('span');
    label.className = 'plexiscript-split-pane-label';
    label.textContent = pane.label;
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'plexiscript-split-pane-close';
    closeBtn.setAttribute('aria-label', 'Close pane ' + pane.label);
    closeBtn.textContent = '\u00d7';
    closeBtn.disabled = !canClosePane(model);
    closeBtn.title = canClosePane(model) ? 'Close pane' : 'At least one pane must stay open';
    closeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      closePane(pane.id);
    });
    head.appendChild(label);
    head.appendChild(closeBtn);
    paneEl.appendChild(head);

    var body = document.createElement('div');
    body.className = 'plexiscript-split-pane-body';
    paneEl.appendChild(body);

    if (index === 0) {
      var mainEl = container.querySelector('.plexiscript-editor-main');
      var minimapEl = container.querySelector('.plexiscript-minimap');
      if (mainEl) body.appendChild(mainEl);
      if (minimapEl && state.showMinimap) body.appendChild(minimapEl);
    } else {
      var f = fileById(pane.fileId);
      secondary = createSecondaryEditor(body, {
        language: state.language,
        fontSize: state.fontSize,
        content: f ? f.content || '' : '',
      });
      secondary.onChange(function (text) {
        var target = fileById(pane.fileId);
        if (target) {
          target.content = text;
          target.dirty = true;
          state.dirty = true;
        }
      });
    }

    paneEl.addEventListener('mousedown', function () { focusPane(pane.id); });
    return paneEl;
  }

  function enableSplit() {
    if (isSplit()) return;
    container = $(MODAL_ID + '-container');
    if (!container || !state.editor) return;

    model = ensureModel();
    model = setPaneFile(model, model.panes[0].id, activeFileId(), currentLabel(activeFileId()));

    // Choose a file for the secondary pane, defaulting to the first other file.
    var second = model.panes[1];
    if (!second || !second.fileId) {
      var other = (state.files || []).find(function (f) { return f.id !== activeFileId(); });
      var secondId = other ? other.id : activeFileId();
      model = second
        ? setPaneFile(model, second.id, secondId, currentLabel(secondId))
        : addPane(model, secondId, currentLabel(secondId));
    }

    splitRoot = document.createElement('div');
    splitRoot.className = 'plexiscript-split';
    model.panes.forEach(function (pane, index) {
      splitRoot.appendChild(buildPaneElement(pane, index));
    });

    container.innerHTML = '';
    container.appendChild(splitRoot);
    attachScrollSync();
    updateActiveStyles();
    var active = activePane(model);
    if (active) focusPane(active.id);
    updateSplitButton();
  }

  function restoreSingle() {
    if (!splitRoot) return;
    detachScrollSync();
    var mainEl = splitRoot.querySelector('.plexiscript-editor-main');
    var minimapEl = splitRoot.querySelector('.plexiscript-minimap');
    if (secondary) {
      secondary.destroy();
      secondary = null;
    }
    if (container) {
      container.innerHTML = '';
      if (mainEl) container.appendChild(mainEl);
      if (minimapEl) container.appendChild(minimapEl);
    }
    splitRoot = null;
    updateSplitButton();
  }

  function toggleSplit() {
    if (isSplit()) {
      restoreSingle();
      return false;
    }
    enableSplit();
    return isSplit();
  }

  function closePane(id) {
    if (!model) return false;
    var result = closePaneModel(model, id);
    if (!result.closed) return false;
    model = result.state;
    restoreSingle();
    model = initialSplitState(activeFileId(), currentLabel(activeFileId()));
    if (state.editor && state.editor.focus) state.editor.focus();
    return true;
  }

  function focusPane(id) {
    if (!model) return;
    model = setActivePaneModel(model, id);
    updateActiveStyles();
    if (id === model.panes[0].id) {
      if (state.editor && state.editor.focus) state.editor.focus();
    } else if (secondary) {
      secondary.focus();
    }
  }

  function focusNeighbor(direction) {
    if (!isSplit()) return;
    var target = neighborPaneId(model, model.activeId, direction);
    if (target) focusPane(target);
  }

  function openInSecondPane(fileId) {
    model = ensureModel();
    if (canAddPane(model)) {
      model = addPane(model, fileId, currentLabel(fileId));
      enableSplit();
      return true;
    }
    model = setPaneFile(model, model.panes[1].id, fileId, currentLabel(fileId));
    if (secondary) secondary.setContent((fileById(fileId) || {}).content || '');
    updatePaneLabels();
    return true;
  }

  function swapPanes() {
    if (!isSplit()) return;
    model = swapPanesModel(model);
    updatePaneLabels();
  }

  function setScrollSync(enabled) {
    model = setScrollSyncModel(ensureModel(), enabled);
    if (model.scrollSync) syncNow();
  }

  function updateActiveStyles() {
    if (!splitRoot || !model) return;
    splitRoot.querySelectorAll('.plexiscript-split-pane').forEach(function (el) {
      var active = el.getAttribute('data-pane-id') === model.activeId;
      el.classList.toggle('active', active);
      el.setAttribute('aria-label', active ? 'Active editor pane' : 'Editor pane');
    });
  }

  function updatePaneLabels() {
    if (!splitRoot || !model) return;
    model.panes.forEach(function (pane) {
      // Relabelling a pane (swap, file change, files-changed refresh) must also
      // refresh the close button's accessible name: it is built from pane.label
      // at creation and would otherwise keep naming the previous file.
      var paneEl = splitRoot.querySelector('[data-pane-id="' + pane.id + '"]');
      if (!paneEl) return;
      var label = paneEl.querySelector('.plexiscript-split-pane-label');
      if (label) label.textContent = pane.label;
      var closeBtn = paneEl.querySelector('.plexiscript-split-pane-close');
      if (closeBtn) closeBtn.setAttribute('aria-label', 'Close pane ' + pane.label);
    });
  }

  function attachScrollSync() {
    detachScrollSync();
    var a = primaryScrollDOM();
    var b = secondary && secondary.scrollDOM;
    if (a) {
      var onA = function () { scheduleMirror('pane-1', b, a); };
      a.addEventListener('scroll', onA, { passive: true });
      scrollListeners.push([a, onA]);
    }
    if (b) {
      var onB = function () { scheduleMirror(model.panes[1].id, a, b); };
      b.addEventListener('scroll', onB, { passive: true });
      scrollListeners.push([b, onB]);
    }
  }

  function detachScrollSync() {
    scheduleMirror.cancel();
    scrollListeners.forEach(function (pair) {
      try { pair[0].removeEventListener('scroll', pair[1]); } catch {}
    });
    scrollListeners = [];
    if (syncFrame) {
      try { cancelAnimationFrame(syncFrame); } catch {}
      syncFrame = null;
    }
    lastDrivenPaneId = null;
  }

  function mirror(sourceId, targetScrollDOM, sourceScrollDOM) {
    if (!model || !model.scrollSync || !targetScrollDOM || !sourceScrollDOM) return;
    if (shouldIgnoreScrollEvent(sourceId, lastDrivenPaneId)) return;
    targetScrollDOM.scrollTop = syncScrollTop(
      {
        scrollTop: sourceScrollDOM.scrollTop,
        scrollHeight: sourceScrollDOM.scrollHeight,
        clientHeight: sourceScrollDOM.clientHeight,
      },
      { scrollHeight: targetScrollDOM.scrollHeight, clientHeight: targetScrollDOM.clientHeight }
    );
    var other = model.panes.find(function (p) { return p.id !== sourceId; });
    lastDrivenPaneId = other ? other.id : null;
    if (syncFrame) {
      try { cancelAnimationFrame(syncFrame); } catch {}
    }
    syncFrame = requestAnimationFrame(function () {
      lastDrivenPaneId = null;
      syncFrame = null;
    });
  }

  function syncNow() {
    var a = primaryScrollDOM();
    var b = secondary && secondary.scrollDOM;
    if (!model || !model.scrollSync || !a || !b) return;
    b.scrollTop = syncScrollTop(
      { scrollTop: a.scrollTop, scrollHeight: a.scrollHeight, clientHeight: a.clientHeight },
      { scrollHeight: b.scrollHeight, clientHeight: b.clientHeight }
    );
  }

  function getState() { return model; }

  function onFilesChanged() {
    if (!model) return;
    model = setPaneFile(model, model.panes[0].id, activeFileId(), currentLabel(activeFileId()));
    updatePaneLabels();
  }

  function destroy() {
    restoreSingle();
    model = null;
    container = null;
  }

  return {
    toggleSplit,
    isSplit,
    enableSplit,
    restoreSingle,
    closePane,
    focusPane,
    focusNeighbor,
    openInSecondPane,
    swapPanes,
    setScrollSync,
    syncNow,
    getState,
    onFilesChanged,
    updateSplitButton,
    destroy,
  };
}

export default { createSplitViewUI };
