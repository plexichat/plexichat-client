import { EditorState, Compartment, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo as cmUndo, redo as cmRedo, undoDepth, redoDepth } from '@codemirror/commands';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput } from '@codemirror/language';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';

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

function _languageExtension(lang) {
  switch (lang) {
    case 'python': return python();
    case 'javascript': return javascript();
    case 'typescript': return javascript({ typescript: true });
    case 'json': return json();
    case 'markdown': return markdown();
    case 'html': return html();
    case 'css': return css();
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
  '&.cm-focused': { outline: 'none' },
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
  destroy: destroy,
};
