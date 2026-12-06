import { EditorState, Compartment, Transaction, StateEffect, StateField, EditorSelection } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, Decoration, WidgetType } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo as cmUndo, redo as cmRedo, undoDepth, redoDepth } from '@codemirror/commands';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput, StreamLanguage, LanguageSupport } from '@codemirror/language';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { go } from '@codemirror/legacy-modes/mode/go';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { c, cpp, java, scala, kotlin, dart } from '@codemirror/legacy-modes/mode/clike';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { r } from '@codemirror/legacy-modes/mode/r';
import { yaml } from '@codemirror/legacy-modes/mode/yaml';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { xml } from '@codemirror/legacy-modes/mode/xml';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { protobuf } from '@codemirror/legacy-modes/mode/protobuf';
import { properties } from '@codemirror/legacy-modes/mode/properties';

// Plexiscript CodeMirror 6 editor adapter.
//
// Replaces the former contentEditable + regex `innerHTML` highlighter with a
// real CodeMirror 6 view (tokenizers, line numbers, history, keymaps). The
// public API surface (createEditor/getContent/setContent/onChange/setLanguage/
// setTheme/setFontSize/setTabSize/setWordWrap/getCursorPosition/
// setCursorPosition/hasSelection/getSelectedText/replaceSelection) is
// preserved so callers that used the old module keep working.

var _view = null;
var _container = null;
var _options = {};
var _changeCallbacks = [];
var _historyCallbacks = [];
var _content = '';
var _language = 'plaintext';
var _theme = 'plexidark';
var _fontSize = 14;
var _tabSize = 4;
var _wordWrap = false;
var _lineNumbers = true;
var _readOnly = false;
var _ignoreChange = false;
var _applyingRemote = false;
var _lastContent = '';
var _undoStack = [];
var _redoStack = [];

var _tabSizeCompartment = new Compartment();
var _lineWrappingCompartment = new Compartment();
var _lineNumbersCompartment = new Compartment();
var _languageCompartment = new Compartment();

// ---- Remote presence (cursors) -------------------------------------------
// A Map of actorId -> { name, pos, color } rendered as a labeled caret in the
// gutter via a decoration field. Positions are mapped through local edits so a
// peer's cursor stays glued to the right text while you type.

// Remote cursor presence is driven by gateway ops carrying an arbitrary actor
// id. An unbounded Map here used to let a hostile/corrupt presence stream grow
// memory without limit and emit one CodeMirror decoration per id on every
// refresh. Cap it and evict the least-recently-inserted actor on overflow, so
// both the map and the decoration set stay bounded.
export var REMOTE_CURSOR_CAP = 64;
export var remoteCursorStats = { evictions: 0 };

var _remoteCursors = new Map();

/** Diagnostics: actor ids currently held by the bounded cursor map. */
export function getRemoteCursorIds() {
  return Array.from(_remoteCursors.keys());
}

function _cursorColor(id) {
    var palette = ['#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#eab308'];
    var h = 0;
    var s = String(id == null ? '' : id);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
}

class _RemoteCursorWidget extends WidgetType {
    constructor(name, color) {
        super();
        this.name = name;
        this.color = color;
    }
    eq(other) {
        return other.name === this.name && other.color === this.color;
    }
    toDOM() {
        var el = document.createElement('span');
        el.className = 'plexiscript-remote-cursor';
        el.setAttribute('aria-hidden', 'true');
        el.style.borderLeft = '2px solid ' + this.color;
        var tag = document.createElement('span');
        tag.className = 'plexiscript-remote-cursor-name';
        tag.style.background = this.color;
        tag.textContent = this.name;
        el.appendChild(tag);
        return el;
    }
    ignoreEvent() {
        return true;
    }
}

var _refreshRemoteCursors = StateEffect.define();

var _remoteCursorField = StateField.define({
    create: function () {
        return Decoration.none;
    },
    update: function (deco, tr) {
        deco = deco.map(tr.changes);
        var refresh = false;
        for (var i = 0; i < tr.effects.length; i++) {
            if (tr.effects[i].is(_refreshRemoteCursors)) {
                refresh = true;
                break;
            }
        }
        if (!refresh) return deco;
        var decos = [];
        _remoteCursors.forEach(function (c) {
            if (c.pos == null || c.pos < 0) return;
            decos.push(Decoration.widget({ widget: new _RemoteCursorWidget(c.name, c.color), side: 1 }).range(c.pos));
        });
        return decos.length ? Decoration.set(decos, true) : Decoration.none;
    },
    provide: function (f) {
        return EditorView.decorations.from(f);
    },
});

function _languageExtension(lang) {
  switch (lang) {
    case 'python': return python();
    case 'javascript': return javascript();
    case 'typescript': return javascript({ typescript: true });
    case 'json': return json();
    case 'markdown': return markdown();
    case 'html': return html();
    case 'css': return css();
    // Languages covered by the @codemirror/legacy-modes stream parsers.
    case 'go': return new LanguageSupport(StreamLanguage.define(go));
    case 'rust': return new LanguageSupport(StreamLanguage.define(rust));
    case 'sql': return new LanguageSupport(StreamLanguage.define(standardSQL));
    case 'cpp': return new LanguageSupport(StreamLanguage.define(cpp));
    case 'c': return new LanguageSupport(StreamLanguage.define(c));
    case 'java': return new LanguageSupport(StreamLanguage.define(java));
    case 'scala': return new LanguageSupport(StreamLanguage.define(scala));
    case 'kotlin': return new LanguageSupport(StreamLanguage.define(kotlin));
    case 'dart': return new LanguageSupport(StreamLanguage.define(dart));
    case 'ruby': return new LanguageSupport(StreamLanguage.define(ruby));
    case 'bash': return new LanguageSupport(StreamLanguage.define(shell));
    case 'sh': return new LanguageSupport(StreamLanguage.define(shell));
    case 'lua': return new LanguageSupport(StreamLanguage.define(lua));
    case 'swift': return new LanguageSupport(StreamLanguage.define(swift));
    case 'r': return new LanguageSupport(StreamLanguage.define(r));
    case 'yaml': return new LanguageSupport(StreamLanguage.define(yaml));
    case 'toml': return new LanguageSupport(StreamLanguage.define(toml));
    case 'xml': return new LanguageSupport(StreamLanguage.define(xml));
    case 'dockerfile': return new LanguageSupport(StreamLanguage.define(dockerFile));
    case 'proto': return new LanguageSupport(StreamLanguage.define(protobuf));
    case 'ini': return new LanguageSupport(StreamLanguage.define(properties));
    default: return null;
  }
}

var _plexiscriptTheme = EditorView.theme({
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
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--plexiscript-accent, #6366f1) 10%, transparent)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--plexiscript-accent, #6366f1) 10%, transparent)',
  },
  // CodeMirror's base theme draws a 1px dotted focus outline on .cm-editor,
  // but .cm-content (the actual focus target) is outline:none, so removing it
  // here leaves keyboard focus invisible. Draw a theme-aware inset ring that
  // stays inside the overflow-hidden editor shell.
  '&.cm-focused': {
    outline: '2px solid var(--ring, var(--accent, #6366f1))',
    outlineOffset: '-2px',
  },
  '.cm-cursor': { borderLeftColor: 'var(--plexiscript-accent, #6366f1)' },
});

function _insertSpaces() {
  if (_readOnly || !_view) return true;
  var head = _view.state.selection.main.head;
  var spaces = ' '.repeat(_tabSize);
  _view.dispatch({
    changes: { from: head, insert: spaces },
    selection: { anchor: head + spaces.length },
    scrollIntoView: true,
  });
  return true;
}

function _buildExtensions() {
  var exts = [
    _plexiscriptTheme,
    _remoteCursorField,
    bracketMatching(),
    indentOnInput(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    history(),
    drawSelection(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    EditorState.readOnly.of(_readOnly),
    EditorView.editable.of(!_readOnly),
    _tabSizeCompartment.of(EditorState.tabSize.of(_tabSize)),
    _lineWrappingCompartment.of(_wordWrap ? EditorView.lineWrapping : []),
    _lineNumbersCompartment.of(_lineNumbers ? lineNumbers() : []),
    _languageCompartment.of(_languageExtension(_language) || []),
    keymap.of([
      { key: 'Tab', run: _insertSpaces },
      { key: 'Shift-Tab', run: _insertSpaces },
      ...defaultKeymap,
      ...historyKeymap,
    ]),
    EditorView.updateListener.of(function (update) {
      if (!update.docChanged) return;
      _content = update.state.doc.toString();
      _lastContent = _content;
      // Keep remote-cursor bookkeeping in sync with the changed document.
      _remoteCursors.forEach(function (c) {
        if (c.pos != null) c.pos = update.changes.mapPos(c.pos, 1);
      });
      _notifyHistoryChange();
      if (_ignoreChange || _applyingRemote) return;
      for (var i = 0; i < _changeCallbacks.length; i++) {
        try { _changeCallbacks[i](_content); } catch {}
      }
    }),
  ];
  return exts;
}

export function createEditor(container, options) {
  options = options || {};
  _container = container;
  _options = options;
  _language = options.language || 'plaintext';
  _theme = options.theme || 'plexidark';
  _fontSize = options.fontSize || 14;
  _tabSize = options.tabSize || 4;
  _wordWrap = options.wordWrap || false;
  _lineNumbers = options.showLineNumbers !== false;
  _readOnly = options.readOnly || false;
  _content = options.content || '';
  _lastContent = _content;
  _undoStack = [];
  _redoStack = [];
  _changeCallbacks = [];
  _historyCallbacks = [];
  _remoteCursors = new Map();

  if (container) container.innerHTML = '';
  if (_view) {
    try { _view.destroy(); } catch {}
    _view = null;
  }
  _view = new EditorView({ state: EditorState.create({ doc: _content, extensions: _buildExtensions() }), parent: container });

  _applyFontSize();
  return _view;
}

function _applyFontSize() {
  if (!_view) return;
  _view.dom.style.setProperty('--plexiscript-font-size', _fontSize + 'px');
}

function _dispatchChanges(from, to, insert) {
  if (!_view) return;
  _applyingRemote = true;
  try {
    _view.dispatch({
      changes: { from: from, to: to, insert: insert },
      scrollIntoView: true,
      annotations: [Transaction.addToHistory.of(false)],
    });
    _content = _view.state.doc.toString();
    _lastContent = _content;
  } finally {
    _applyingRemote = false;
  }
}

export function getContent() {
  if (_view) return _view.state.doc.toString();
  return _content;
}

export function setContent(text) {
  text = text == null ? '' : String(text);
  _content = text;
  _lastContent = text;
  if (!_view) return;
  if (text === _view.state.doc.toString()) return;
  _ignoreChange = true;
  try {
    _view.dispatch({
      changes: { from: 0, to: _view.state.doc.length, insert: text },
      annotations: [Transaction.addToHistory.of(false)],
    });
  } finally {
    _ignoreChange = false;
  }
}

export function onChange(callback) {
  if (typeof callback === 'function') {
    _changeCallbacks.push(callback);
  }
}

export function onHistoryChange(callback) {
  if (typeof callback === 'function') {
    _historyCallbacks.push(callback);
  }
}

function _notifyHistoryChange() {
  for (var i = 0; i < _historyCallbacks.length; i++) {
    try { _historyCallbacks[i](); } catch {}
  }
}

export function setLanguage(lang) {
  _language = lang;
  if (!_view) return;
  var langExt = _languageExtension(lang);
  _view.dispatch({
    effects: _languageCompartment.reconfigure(langExt ? [langExt] : []),
  });
}

export function setTheme(themeName) {
  _theme = themeName;
  if (!_view) return;
  _view.dom.style.setProperty('--plexiscript-theme', themeName);
}

export function setFontSize(px) {
  _fontSize = px;
  _applyFontSize();
}

export function setTabSize(n) {
  _tabSize = n;
  if (_view) {
    _view.dispatch({ effects: _tabSizeCompartment.reconfigure(EditorState.tabSize.of(n)) });
  }
}

export function setWordWrap(enabled) {
  _wordWrap = !!enabled;
  if (_view) {
    _view.dispatch({
      effects: _lineWrappingCompartment.reconfigure(_wordWrap ? EditorView.lineWrapping : []),
    });
  }
}

export function setLineNumbers(enabled) {
  _lineNumbers = !!enabled;
  if (_view) {
    _view.dispatch({
      effects: _lineNumbersCompartment.reconfigure(_lineNumbers ? lineNumbers() : []),
    });
  }
}

function _offsetFromLineCh(line, ch) {
  var doc = _view.state.doc;
  var clampedLine = Math.max(1, Math.min(line, doc.lines));
  var lineText = doc.line(clampedLine).text;
  var clampedCh = Math.max(0, Math.min(ch, lineText.length));
  return doc.line(clampedLine).from + clampedCh;
}

export function getCursorPosition() {
  if (!_view) return { line: 1, ch: 1 };
  var pos = _view.state.selection.main.head;
  var line = _view.state.doc.lineAt(pos);
  return { line: line.number, ch: pos - line.from + 1 };
}

export function setCursorPosition(line, ch) {
  if (!_view) return;
  var pos = _offsetFromLineCh(line, ch);
  _view.dispatch({
    selection: { anchor: pos },
    scrollIntoView: true,
  });
  _view.focus();
}

export function getSelectionOffset() {
  if (!_view) return 0;
  return _view.state.selection.main.from;
}

export function setCursorOffset(pos) {
  if (!_view) return;
  var p = Math.max(0, Math.min(Number(pos) || 0, _view.state.doc.length));
  _view.dispatch({ selection: { anchor: p }, scrollIntoView: true });
  _view.focus();
}

export function selectRange(from, to) {
  if (!_view) return;
  var docLen = _view.state.doc.length;
  var a = Math.max(0, Math.min(Number(from) || 0, docLen));
  var b = Math.max(a, Math.min(Number(to) || 0, docLen));
  _view.dispatch({ selection: { anchor: a, head: b }, scrollIntoView: true });
  _view.focus();
}

// Select several ranges at once (used for linked snippet tab-stops so typing
// edits every occurrence of a repeated `$1` placeholder simultaneously).
export function selectRanges(ranges) {
  if (!_view) return;
  var docLen = _view.state.doc.length;
  var list = (ranges || []).map(function (r) {
    var from = Math.max(0, Math.min(Number(r.from) || 0, docLen));
    var to = Math.max(from, Math.min(Number(r.to) || 0, docLen));
    return EditorSelection.range(from, to);
  });
  if (!list.length) return;
  _view.dispatch({ selection: EditorSelection.create(list), scrollIntoView: true });
  _view.focus();
}

export function hasSelection() {
  if (!_view) return false;
  var sel = _view.state.selection.main;
  return !sel.empty;
}

export function getSelectedText() {
  if (!_view) return '';
  var sel = _view.state.selection.main;
  if (sel.empty) return '';
  return _view.state.sliceDoc(sel.from, sel.to);
}

export function replaceSelection(text) {
  if (!_view || _readOnly) return;
  var sel = _view.state.selection.main;
  _applyingRemote = true;
  try {
    _view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: text },
      selection: { anchor: sel.from + text.length },
      scrollIntoView: true,
      annotations: [Transaction.addToHistory.of(false)],
    });
    _content = _view.state.doc.toString();
    _lastContent = _content;
  } finally {
    _applyingRemote = false;
  }
}

export function focus() {
  if (_view) _view.focus();
}

export function setRemoteCursor(actorId, name, pos) {
  var id = String(actorId);
  // Evict before inserting a *new* actor once at the cap. Re-setting an actor
  // that is already present never evicts anyone, so a high-frequency presence
  // tick for one peer cannot churn the map.
  while (_remoteCursors.size >= REMOTE_CURSOR_CAP && !_remoteCursors.has(id)) {
    var oldest = _remoteCursors.keys().next().value;
    if (oldest === undefined) break;
    _remoteCursors.delete(oldest);
    remoteCursorStats.evictions += 1;
  }
  _remoteCursors.set(id, {
    name: String(name == null ? 'User' : name).slice(0, 40),
    pos: Math.max(0, Number(pos) || 0),
    color: _cursorColor(actorId),
  });
  if (_view) _view.dispatch({ effects: _refreshRemoteCursors.of(null) });
}

export function clearRemoteCursor(actorId) {
  _remoteCursors.delete(String(actorId));
  if (_view) _view.dispatch({ effects: _refreshRemoteCursors.of(null) });
}

export function lineChToOffset(line, ch) {
  if (!_view) return 0;
  return _offsetFromLineCh(line, ch);
}

export function undo() {
  if (_view && !_readOnly) {
    cmUndo(_view);
    _content = _view.state.doc.toString();
    _lastContent = _content;
  }
}

export function redo() {
  if (_view && !_readOnly) {
    cmRedo(_view);
    _content = _view.state.doc.toString();
    _lastContent = _content;
  }
}

export function canUndo() {
  return _view ? undoDepth(_view.state) > 0 : false;
}

export function canRedo() {
  return _view ? redoDepth(_view.state) > 0 : false;
}

export function getView() {
  return _view;
}

export function applyRemoteOp(op) {
  if (!_view || !op || typeof op !== 'object') return false;
  var doc = _view.state.doc;
  var docLength = doc.length;
  var type = op.type;
  if (type === 'insert' && op.text != null && op.index != null) {
    var idx = Math.max(0, Math.min(op.index, docLength));
    _dispatchChanges(idx, idx, op.text);
    return true;
  }
  if (type === 'delete' && op.index != null && op.length != null) {
    var from = Math.max(0, Math.min(op.index, docLength));
    var to = Math.max(from, Math.min(from + op.length, docLength));
    _dispatchChanges(from, to, '');
    return true;
  }
  if (type === 'replace' && op.index != null && op.length != null && op.text != null) {
    var rFrom = Math.max(0, Math.min(op.index, docLength));
    var rTo = Math.max(rFrom, Math.min(rFrom + op.length, docLength));
    _dispatchChanges(rFrom, rTo, op.text);
    return true;
  }
  if (type === 'content' && typeof op.content === 'string') {
    setContent(op.content);
    return true;
  }
  return false;
}

export function applyRemoteContent(content) {
  if (typeof content === 'string') {
    setContent(content);
    return true;
  }
  return false;
}

export function destroy() {
  if (_view) {
    try { _view.destroy(); } catch {}
    _view = null;
  }
  _changeCallbacks = [];
  _container = null;
  _options = {};
}

export default {
  createEditor: createEditor,
  getContent: getContent,
  setContent: setContent,
  onChange: onChange,
  setLanguage: setLanguage,
  setTheme: setTheme,
  setFontSize: setFontSize,
  setTabSize: setTabSize,
  setWordWrap: setWordWrap,
  setLineNumbers: setLineNumbers,
  getCursorPosition: getCursorPosition,
  setCursorPosition: setCursorPosition,
  hasSelection: hasSelection,
  getSelectedText: getSelectedText,
  replaceSelection: replaceSelection,
  focus: focus,
  undo: undo,
  redo: redo,
  canUndo: canUndo,
  canRedo: canRedo,
  getView: getView,
  applyRemoteOp: applyRemoteOp,
  applyRemoteContent: applyRemoteContent,
  setRemoteCursor: setRemoteCursor,
  clearRemoteCursor: clearRemoteCursor,
  lineChToOffset: lineChToOffset,
  getSelectionOffset: getSelectionOffset,
  setCursorOffset: setCursorOffset,
  selectRange: selectRange,
  selectRanges: selectRanges,
  destroy: destroy,
};
