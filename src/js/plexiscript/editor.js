import { state as workspaceState, setActiveFile, getActiveFile } from './workspace.js';

var CodeMirrorRef = null;
if (typeof window !== 'undefined') {
  if (typeof window.CodeMirror !== 'undefined') CodeMirrorRef = window.CodeMirror;
  if (typeof window.cm6 !== 'undefined') CodeMirrorRef = window.cm6;
}

var _editor = null;
var _container = null;
var _options = {};
var _changeCallbacks = [];
var _content = '';
var _language = 'plaintext';
var _theme = 'default';
var _fontSize = 14;
var _tabSize = 4;
var _wordWrap = false;
var _lineNumbers = true;
var _textArea = null;
var _gutterEl = null;
var _undoStack = [];
var _redoStack = [];
var _lastContent = '';
var _ignoreChange = false;

function _escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _createContentEditableEditor(container, options) {
  var wrap = document.createElement('div');
  wrap.className = 'plexiscript-editor-wrap';

  if (options.showLineNumbers !== false) {
    var gutter = document.createElement('div');
    gutter.className = 'plexiscript-gutter';
    gutter.style.cssText = 'width:40px;text-align:right;padding-right:8px;color:#888;font-family:monospace;font-size:' + (options.fontSize || 14) + 'px;background:#1e1e2e;color:#cdd6f4;border-right:1px solid #313244;overflow:hidden;user-select:none;flex-shrink:0;';
    _gutterEl = gutter;
    wrap.appendChild(gutter);
  }

  var editor = document.createElement('div');
  editor.className = 'plexiscript-editor';
  editor.contentEditable = !options.readOnly;
  editor.spellcheck = false;
  editor.style.cssText = 'flex:1;outline:none;overflow:auto;font-family:monospace;font-size:' + (options.fontSize || 14) + 'px;tab-size:' + (options.tabSize || 4) + ';white-space:' + (options.wordWrap ? 'pre-wrap' : 'pre') + ';word-wrap:' + (options.wordWrap ? 'break-word' : 'normal') + ';background:#1e1e2e;color:#cdd6f4;padding:8px;line-height:1.5;';
  if (options.content) {
    editor.textContent = options.content;
    _content = options.content;
    _lastContent = options.content;
  }

  _editor = editor;
  _container = container;
  _options = options;

  wrap.appendChild(editor);
  container.appendChild(wrap);
  container.style.cssText = 'display:flex;flex-direction:column;height:100%;';

  editor.addEventListener('input', function () {
    if (_ignoreChange) return;
    _content = editor.innerText || '';
    _undoStack.push(_lastContent);
    if (_undoStack.length > 100) _undoStack.shift();
    _redoStack = [];
    _lastContent = _content;
    _updateLineNumbers();
    for (var i = 0; i < _changeCallbacks.length; i++) {
      try { _changeCallbacks[i](_content); } catch (e) { /* ignore */ }
    }
  });

  editor.addEventListener('keydown', function (e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (options.readOnly) return;
      var spaces = ' '.repeat(_tabSize);
      document.execCommand('insertText', false, spaces);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      if (e.shiftKey) { _redo(); } else { _undo(); }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
      e.preventDefault();
      _redo();
    }
  });

  editor.addEventListener('scroll', function () {
    if (_gutterEl) _gutterEl.scrollTop = editor.scrollTop;
  });

  _updateLineNumbers();
  return editor;
}

function _updateLineNumbers() {
  if (!_gutterEl || !_editor) return;
  var text = _editor.innerText || '';
  var lines = text.split('\n');
  var count = lines.length;
  _gutterEl.innerHTML = '';
  for (var i = 1; i <= count; i++) {
    var div = document.createElement('div');
    div.textContent = String(i);
    div.style.cssText = 'height:1.5em;line-height:1.5;';
    _gutterEl.appendChild(div);
  }
}

function _applyCM6Content(text) {
  if (CodeMirrorRef && _editor && _editor.isContentEditable === false) {
    try {
      var view = _editor;
      var tx = view.state.update({
        changes: { from: 0, to: view.state.doc.length, insert: text }
      });
      view.update([tx]);
      return;
    } catch (e) { /* fall through */ }
  }
  if (_editor) {
    _editor.textContent = text;
  }
  _content = text;
  _lastContent = text;
}

function _insertTextAt(pos, text) {
  if (pos < 0) pos = 0;
  var current = getContent();
  var before = current.substring(0, pos);
  var after = current.substring(pos);
  var result = before + text + after;
  setContent(result);
  return pos + text.length;
}

function _deleteRange(from, to) {
  if (from < 0) from = 0;
  var current = getContent();
  if (to > current.length) to = current.length;
  if (from >= to) return from;
  var before = current.substring(0, from);
  var after = current.substring(to);
  var result = before + after;
  setContent(result);
  return from;
}

function _undo() {
  if (_undoStack.length === 0) return;
  _redoStack.push(_content);
  _ignoreChange = true;
  setContent(_undoStack.pop());
  _ignoreChange = false;
  _updateLineNumbers();
}

function _redo() {
  if (_redoStack.length === 0) return;
  _undoStack.push(_content);
  _ignoreChange = true;
  setContent(_redoStack.pop());
  _ignoreChange = false;
  _updateLineNumbers();
}

export function createEditor(container, options) {
  options = options || {};
  _container = container;
  _options = options;
  _language = options.language || 'plaintext';
  _theme = options.theme || 'default';
  _fontSize = options.fontSize || 14;
  _tabSize = options.tabSize || 4;
  _wordWrap = options.wordWrap || false;
  _lineNumbers = options.showLineNumbers !== false;
  _content = options.content || '';
  _lastContent = _content;
  _undoStack = [];
  _redoStack = [];

  if (CodeMirrorRef && typeof CodeMirrorRef === 'object') {
    try {
      var editorEl = document.createElement('div');
      container.appendChild(editorEl);
      var cmOptions = {
        value: _content,
        lineNumbers: _lineNumbers,
        tabSize: _tabSize,
        wordWrap: _wordWrap,
        theme: _theme,
        lineWrapping: _wordWrap,
        fontSize: _fontSize,
        readOnly: options.readOnly || false,
      };
      if (typeof CodeMirrorRef === 'function') {
        _editor = CodeMirrorRef(editorEl, cmOptions);
      }
      if (_editor && typeof _editor.on === 'function') {
        _editor.on('change', function () {
          if (_ignoreChange) return;
          _content = _editor.getValue ? _editor.getValue() : _editor.getText ? _editor.getText() : '';
          for (var i = 0; i < _changeCallbacks.length; i++) {
            try { _changeCallbacks[i](_content); } catch (e) { /* ignore */ }
          }
        });
      }
      return _editor;
    } catch (e) { /* fall through to contenteditable */ }
  }

  container.style.cssText = 'display:flex;flex-direction:column;height:100%;';
  return _createContentEditableEditor(container, options);
}

export function getContent() {
  if (_editor) {
    if (typeof _editor.getValue === 'function') {
      return _editor.getValue();
    }
    if (typeof _editor.getText === 'function') {
      return _editor.getText();
    }
    return _editor.innerText || _editor.textContent || '';
  }
  return _content;
}

export function setContent(text) {
  _content = text == null ? '' : String(text);
  _lastContent = _content;
  _ignoreChange = true;
  if (_editor) {
    if (typeof _editor.setValue === 'function') {
      _editor.setValue(_content);
    } else if (typeof _editor.getText === 'function') {
      _editor.getText(_content);
    } else {
      _editor.textContent = _content;
    }
  }
  _ignoreChange = false;
  _updateLineNumbers();
}

export function onChange(callback) {
  if (typeof callback === 'function') {
    _changeCallbacks.push(callback);
  }
}

export function setLanguage(lang) {
  _language = lang;
}

export function setTheme(themeName) {
  _theme = themeName;
  if (_editor && typeof _editor.setOption === 'function') {
    _editor.setOption('theme', themeName);
  }
  var editorEl = _editor && _editor.getWrapperElement ? _editor.getWrapperElement() : (_editor ? _editor : null);
  if (editorEl && editorEl.style) {
    editorEl.style.setProperty('--plexiscript-theme', themeName);
  }
}

export function setFontSize(px) {
  _fontSize = px;
  if (_editor) {
    if (typeof _editor.setFontSize === 'function') {
      _editor.setFontSize(px);
    } else if (_editor.style) {
      _editor.style.fontSize = px + 'px';
    }
  }
}

export function setTabSize(n) {
  _tabSize = n;
  if (_editor && typeof _editor.setOption === 'function') {
    _editor.setOption('tabSize', n);
  }
  if (_editor && _editor.style) {
    _editor.style.tabSize = String(n);
  }
}

export function setWordWrap(enabled) {
  _wordWrap = enabled;
  if (_editor && typeof _editor.setOption === 'function') {
    _editor.setOption('lineWrapping', enabled);
  }
  if (_editor && _editor.style) {
    _editor.style.whiteSpace = enabled ? 'pre-wrap' : 'pre';
    _editor.style.wordWrap = enabled ? 'break-word' : 'normal';
  }
}

export function getCursorPosition() {
  if (!_editor) return { line: 1, ch: 1 };
  var text = getContent();
  var pos = 0;
  if (typeof _editor.getCursor === 'function') {
    var cursor = _editor.getCursor();
    pos = cursor.ch || 0;
  } else if (typeof _editor.selectionStart === 'number') {
    pos = _editor.selectionStart;
  } else {
    var sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      var range = sel.getRangeAt(0);
      var preRange = document.createRange();
      preRange.selectNodeContents(_editor);
      preRange.setEnd(range.startContainer, range.startOffset);
      pos = preRange.toString().length;
    }
  }
  var before = text.substring(0, pos);
  var lines = before.split('\n');
  return { line: lines.length, ch: lines[lines.length - 1].length + 1 };
}

export function setCursorPosition(line, ch) {
  if (!_editor) return;
  var text = getContent();
  var lines = text.split('\n');
  var clampedLine = Math.max(1, Math.min(line, lines.length));
  var clampedCh = Math.max(0, Math.min(ch, (lines[clampedLine - 1] || '').length));
  var pos = 0;
  for (var i = 0; i < clampedLine - 1; i++) {
    pos += (lines[i] || '').length + 1;
  }
  pos += clampedCh;
  if (typeof _editor.setCursor === 'function') {
    _editor.setCursor(pos);
  } else if (typeof _editor.selectionStart === 'number') {
    _editor.focus();
    _editor.selectionStart = pos;
    _editor.selectionEnd = pos;
  } else {
    var sel = window.getSelection();
    var range = document.createRange();
    range.setStart(_editor.firstChild || _editor, Math.min(pos, (_editor.textContent || '').length));
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

export function hasSelection() {
  if (!_editor) return false;
  if (typeof _editor.somethingSelected === 'function') {
    return _editor.somethingSelected();
  }
  if (typeof _editor.selectionStart === 'number' && typeof _editor.selectionEnd === 'number') {
    return _editor.selectionStart !== _editor.selectionEnd;
  }
  var sel = window.getSelection();
  return sel && sel.rangeCount > 0 && !sel.getRangeAt(0).collapsed;
}

export function getSelectedText() {
  if (!_editor) return '';
  if (typeof _editor.getSelection === 'function') {
    return _editor.getSelection();
  }
  if (typeof _editor.selectionStart === 'number' && typeof _editor.selectionEnd === 'number') {
    return (_editor.value || '').substring(_editor.selectionStart, _editor.selectionEnd);
  }
  var sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    return sel.toString();
  }
  return '';
}

export function replaceSelection(text) {
  if (!_editor) return;
  if (typeof _editor.replaceSelection === 'function') {
    _editor.replaceSelection(text);
  } else if (typeof _editor.selectionStart === 'number') {
    var start = _editor.selectionStart;
    var end = _editor.selectionEnd;
    var val = _editor.value || '';
    _editor.value = val.substring(0, start) + text + val.substring(end);
    _editor.selectionStart = start + text.length;
    _editor.selectionEnd = start + text.length;
    _content = _editor.value;
    _lastContent = _content;
    for (var i = 0; i < _changeCallbacks.length; i++) {
      try { _changeCallbacks[i](_content); } catch (e) { /* ignore */ }
    }
  } else {
    document.execCommand('insertText', false, text);
  }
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
  getCursorPosition: getCursorPosition,
  setCursorPosition: setCursorPosition,
  hasSelection: hasSelection,
  getSelectedText: getSelectedText,
  replaceSelection: replaceSelection,
};
