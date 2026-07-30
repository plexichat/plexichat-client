export var defaultShortcuts = {
  'Ctrl+S': { action: 'save', description: 'Save file', preventDefault: true },
  'Cmd+S': { action: 'save', description: 'Save file', preventDefault: true },
  'Ctrl+Shift+S': { action: 'save-as', description: 'Save as', preventDefault: true },
  'Cmd+Shift+S': { action: 'save-as', description: 'Save as', preventDefault: true },
  'Ctrl+P': { action: 'command-palette', description: 'Command palette', preventDefault: true },
  'Cmd+P': { action: 'command-palette', description: 'Command palette', preventDefault: true },
  'Ctrl+Shift+P': { action: 'command-palette', description: 'Command palette (fallback)', preventDefault: true },
  'Cmd+Shift+P': { action: 'command-palette', description: 'Command palette (fallback)', preventDefault: true },
  'Ctrl+/': { action: 'toggle-comment', description: 'Toggle line comment', preventDefault: true },
  'Cmd+/': { action: 'toggle-comment', description: 'Toggle line comment', preventDefault: true },
  'Ctrl+K': { action: 'keybindings-reference', description: 'Toggle keybinding reference', preventDefault: true },
  'Cmd+K': { action: 'keybindings-reference', description: 'Toggle keybinding reference', preventDefault: true },
  'F2': { action: 'rename-symbol', description: 'Rename symbol', preventDefault: true },
  'F5': { action: 'format-document', description: 'Format document', preventDefault: true },
  'F11': { action: 'toggle-fullscreen', description: 'Toggle full screen', preventDefault: true },
  'Ctrl+F': { action: 'find', description: 'Find', preventDefault: true },
  'Cmd+F': { action: 'find', description: 'Find', preventDefault: true },
  'Ctrl+H': { action: 'find-replace', description: 'Find and replace', preventDefault: true },
  'Cmd+H': { action: 'find-replace', description: 'Find and replace', preventDefault: true },
  'Ctrl+G': { action: 'go-to-line', description: 'Go to line', preventDefault: true },
  'Cmd+G': { action: 'go-to-line', description: 'Go to line', preventDefault: true },
};

var _shortcuts = {};
var _handlers = {};

function _normalizeKeys(event) {
  var parts = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.shiftKey) parts.push('Shift');
  if (event.altKey) parts.push('Alt');
  var key = event.key;
  if (key.length === 1) {
    key = key.toUpperCase();
  } else {
    key = key.charAt(0).toUpperCase() + key.slice(1);
  }
  parts.push(key);
  return parts.join('+');
}

function _matchShortcut(keys) {
  var normalized = keys.replace(/\s+/g, '');
  for (var shortcut in defaultShortcuts) {
    if (Object.prototype.hasOwnProperty.call(defaultShortcuts, shortcut)) {
      var comp = shortcut.replace(/\s+/g, '');
      if (comp === normalized) return shortcut;
    }
  }
  for (var registered in _shortcuts) {
    if (Object.prototype.hasOwnProperty.call(_shortcuts, registered)) {
      var regComp = registered.replace(/\s+/g, '');
      if (regComp === normalized) return registered;
    }
  }
  return null;
}

export function registerShortcut(keys, description, handler) {
  if (!keys || typeof handler !== 'function') return false;
  _shortcuts[keys] = { description: description || '', handler: handler };
  return true;
}

export function handleKeydown(event) {
  var matched = _matchShortcut(event.ctrlKey ? 'Ctrl+' + event.key : event.metaKey ? 'Cmd+' + event.key : '');
  if (!matched) {
    var raw = _buildKeyCombo(event);
    matched = _matchShortcut(raw);
  }
  if (!matched) return false;

  var shortcutInfo = defaultShortcuts[matched] || _shortcuts[matched];
  if (!shortcutInfo) return false;

  if (shortcutInfo.preventDefault !== false) {
    event.preventDefault();
  }
  if (shortcutInfo.stopPropagation) {
    event.stopPropagation();
  }

  var handler = shortcutInfo.handler;
  if (typeof handler === 'function') {
    handler(event, matched);
    return true;
  }
  if (typeof _handlers[matched] === 'function') {
    _handlers[matched](event, matched);
    return true;
  }
  return false;
}

function _buildKeyCombo(event) {
  var parts = [];
  if (event.ctrlKey || event.metaKey) parts.push((event.metaKey && !event.ctrlKey) ? 'Cmd' : 'Ctrl');
  if (event.shiftKey) parts.push('Shift');
  if (event.altKey) parts.push('Alt');
  var key = event.key;
  if (key === 'Process') key = '';
  if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
    parts.push(key.toUpperCase());
  } else {
    parts.push(key.charAt(0).toUpperCase() + key.slice(1));
  }
  return parts.join('+');
}

export function setHandler(actionName, handler) {
  if (typeof handler === 'function') {
    _handlers[actionName] = handler;
  }
}

export function getDefaultShortcuts() {
  return Object.assign({}, defaultShortcuts);
}

export function getAllActionNames() {
  return Object.keys(defaultShortcuts).concat(Object.keys(_shortcuts));
}

export default {
  defaultShortcuts: defaultShortcuts,
  registerShortcut: registerShortcut,
  handleKeydown: handleKeydown,
  setHandler: setHandler,
  getDefaultShortcuts: getDefaultShortcuts,
  getAllActionNames: getAllActionNames,
};
