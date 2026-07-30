var _ws = null;
var _connected = false;
var _serverUrl = '';
var _docId = '';
var _token = '';
var _pendingQueue = [];
var _remoteChangeCallbacks = [];
var _debounceTimer = null;
var _localCursor = { line: 1, ch: 1 };
var _localSelection = null;
var _onRemoteCursor = null;
var _onRemoteContent = null;

export function connect(serverUrl, docId, token) {
  if (!serverUrl) return false;
  _serverUrl = serverUrl;
  _docId = docId || '';
  _token = token || '';

  if (_ws && (_ws.readyState === WebSocket.OPEN || _ws.readyState === WebSocket.CONNECTING)) {
    return true;
  }

  try {
    var url = serverUrl;
    if (url.indexOf('ws://') !== 0 && url.indexOf('wss://') !== 0) {
      url = 'ws://' + url;
    }
    if (_ws) {
      _ws.close();
    }
    _ws = new WebSocket(url);

    _ws.onopen = function () {
      _connected = true;
      var msg = JSON.stringify({ type: 'join', docId: _docId, token: _token });
      _ws.send(msg);
      _flushPending();
    };

    _ws.onmessage = function (event) {
      try {
        var data = JSON.parse(event.data);
        if (!data || typeof data.type !== 'string') return;
        switch (data.type) {
          case 'op':
            _handleRemoteOpMessage(data.op);
            break;
          case 'sync':
            _handleRemoteSyncMessage(data.content);
            break;
          case 'cursor':
            if (typeof _onRemoteCursor === 'function') {
              _onRemoteCursor(data.actorId, data.cursor);
            }
            break;
          default:
            break;
        }
      } catch (e) { /* ignore malformed messages */ }
    };

    _ws.onerror = function () {
      _connected = false;
    };

    _ws.onclose = function () {
      _connected = false;
    };
  } catch (e) {
    _connected = false;
    return false;
  }

  return _connected;
}

export function sendChange(change) {
  if (!_ws || _ws.readyState !== WebSocket.OPEN) {
    _pendingQueue.push(change);
    return false;
  }
  try {
    var msg = JSON.stringify({ type: 'op', docId: _docId, change: change });
    _ws.send(msg);
    return true;
  } catch (e) {
    return false;
  }
}

export function handleRemoteOp(op) {
  if (!op || typeof op !== 'object') return false;
  var type = op.type;
  if (type === 'insert') {
    return _applyInsert(op.index, op.text);
  } else if (type === 'delete') {
    return _applyDelete(op.index, op.length);
  } else if (type === 'replace') {
    _applyDelete(op.index, op.length);
    return _applyInsert(op.index, op.text);
  } else if (type === 'content') {
    if (typeof _onRemoteContent === 'function') {
      _onRemoteContent(op.content);
    }
    return true;
  }
  return false;
}

export function handleRemoteSync(fullContent) {
  if (typeof fullContent !== 'string') return false;
  _documentContent = fullContent;
  _cursor = _computeCursorFromIndex(fullContent.length);
  for (var i = 0; i < _remoteChangeCallbacks.length; i++) {
    try { _remoteChangeCallbacks[i]({ type: 'sync', content: fullContent }); } catch (e) { /* ignore */ }
  }
  return true;
}

export function broadcastDelta() {
  var delta = {
    cursor: _localCursor,
    selection: _localSelection,
    timestamp: Date.now(),
  };
  if (_ws && _ws.readyState === WebSocket.OPEN) {
    try {
      _ws.send(JSON.stringify({ type: 'cursor', docId: _docId, delta: delta }));
    } catch (e) { /* ignore */ }
  }
  return delta;
}

export function onRemoteChange(callback) {
  if (typeof callback === 'function') {
    _remoteChangeCallbacks.push(callback);
  }
}

export function onRemoteCursor(callback) {
  _onRemoteCursor = callback;
}

export function onRemoteContent(callback) {
  _onRemoteContent = callback;
}

export function disconnect() {
  _connected = false;
  if (_ws) {
    try {
      _ws.close();
    } catch (e) { /* ignore */ }
    _ws = null;
  }
  _pendingQueue = [];
  _remoteChangeCallbacks = [];
  if (_debounceTimer) {
    clearTimeout(_debounceTimer);
    _debounceTimer = null;
  }
}

export function isConnected() {
  return _connected && _ws && _ws.readyState === WebSocket.OPEN;
}

function _handleRemoteOpMessage(op) {
  if (!op) return;
  for (var i = 0; i < _remoteChangeCallbacks.length; i++) {
    try { _remoteChangeCallbacks[i](op); } catch (e) { /* ignore */ }
  }
  handleRemoteOp(op);
}

function _handleRemoteSyncMessage(content) {
  if (typeof content !== 'string') return;
  for (var i = 0; i < _remoteChangeCallbacks.length; i++) {
    try { _remoteChangeCallbacks[i]({ type: 'sync', content: content }); } catch (e) { /* ignore */ }
  }
  handleRemoteSync(content);
}

var _documentContent = '';
var _cursor = { line: 1, ch: 1 };

function _applyInsert(index, text) {
  if (index == null || text == null) return false;
  if (index < 0) index = 0;
  if (index > _documentContent.length) index = _documentContent.length;
  _documentContent = _documentContent.substring(0, index) + text + _documentContent.substring(index);
  _cursor = _computeCursorFromIndex(index + text.length);
  for (var i = 0; i < _remoteChangeCallbacks.length; i++) {
    try { _remoteChangeCallbacks[i]({ type: 'insert', index: index, text: text, content: _documentContent }); } catch (e) { /* ignore */ }
  }
  return true;
}

function _applyDelete(index, length) {
  if (index == null || length == null) return false;
  if (index < 0) index = 0;
  if (index >= _documentContent.length) return false;
  var end = Math.min(index + length, _documentContent.length);
  _documentContent = _documentContent.substring(0, index) + _documentContent.substring(end);
  _cursor = _computeCursorFromIndex(index);
  for (var i = 0; i < _remoteChangeCallbacks.length; i++) {
    try { _remoteChangeCallbacks[i]({ type: 'delete', index: index, length: end - index, content: _documentContent }); } catch (e) { /* ignore */ }
  }
  return true;
}

function _computeCursorFromIndex(index) {
  var text = _documentContent.substring(0, Math.min(index, _documentContent.length));
  var lines = text.split('\n');
  return { line: lines.length, ch: lines[lines.length - 1].length + 1 };
}

function _flushPending() {
  if (_pendingQueue.length === 0) return;
  var queue = _pendingQueue.slice();
  _pendingQueue = [];
  for (var i = 0; i < queue.length; i++) {
    sendChange(queue[i]);
  }
}

function debounce(fn, delay) {
  var timer = null;
  return function () {
    var args = arguments;
    var ctx = this;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { fn.apply(ctx, args); }, delay);
  };
}

var debouncedBroadcast = debounce(broadcastDelta, 200);
export { debouncedBroadcast as broadcastDeltaDebounced };

export default {
  connect: connect,
  sendChange: sendChange,
  handleRemoteOp: handleRemoteOp,
  handleRemoteSync: handleRemoteSync,
  broadcastDelta: broadcastDelta,
  onRemoteChange: onRemoteChange,
  onRemoteCursor: onRemoteCursor,
  onRemoteContent: onRemoteContent,
  disconnect: disconnect,
  isConnected: isConnected,
};
