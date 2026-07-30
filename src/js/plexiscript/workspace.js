var workspaceState = {
  files: new Map(),
  activeFile: null,
};

var _tabContainer = null;
var _changeCallbacks = [];

function _notifyChange(action, filePath) {
  for (var i = 0; i < _changeCallbacks.length; i++) {
    try { _changeCallbacks[i](action, filePath, workspaceState); } catch { /* ignore */ }
  }
}

export const state = workspaceState;

export function openFile(path, content, language) {
  if (!path) return false;
  var ext = '';
  var dotIdx = path.lastIndexOf('.');
  if (dotIdx > 0) ext = path.substring(dotIdx);
  var name = path.substring(path.lastIndexOf('/') + 1).substring(path.lastIndexOf('\\') + 1);
  if (!language) {
    language = ext.replace('.', '') || 'plaintext';
  }
  var fileObj = {
    name: name,
    path: path,
    content: content || '',
    language: language,
    saved: true,
  };
  workspaceState.files.set(path, fileObj);
  workspaceState.activeFile = path;
  _notifyChange('open', path);
  return true;
}

export function closeFile(path) {
  if (!path) return false;
  if (!workspaceState.files.has(path)) return false;
  workspaceState.files.delete(path);
  if (workspaceState.activeFile === path) {
    var next = null;
    workspaceState.files.forEach(function (f, k) {
      if (!next) next = k;
    });
    workspaceState.activeFile = next;
  }
  _notifyChange('close', path);
  return true;
}

export function setActiveFile(path) {
  if (!path) {
    workspaceState.activeFile = null;
    _notifyChange('active', null);
    return false;
  }
  if (!workspaceState.files.has(path)) return false;
  workspaceState.activeFile = path;
  _notifyChange('active', path);
  return true;
}

export function getActiveFile() {
  if (!workspaceState.activeFile) return null;
  return workspaceState.files.get(workspaceState.activeFile) || null;
}

export function getOpenFiles() {
  var paths = [];
  workspaceState.files.forEach(function (f, k) {
    paths.push(k);
  });
  return paths;
}

export function saveFile(path, content) {
  var file = workspaceState.files.get(path);
  if (!file) return false;
  file.content = content != null ? String(content) : '';
  file.saved = true;
  _notifyChange('save', path);
  return true;
}

export function hasUnsavedChanges() {
  var found = false;
  workspaceState.files.forEach(function (f) {
    if (!f.saved) found = true;
  });
  return found;
}

export function renderFileTabs(container) {
   if (!container) return;
   _tabContainer = container;
   container.innerHTML = '';
   var tabBar = document.createElement('div');
   tabBar.className = 'plexiscript-tabs';
   tabBar.style.cssText = 'display:flex;align-items:stretch;background:#1e1e2e;border-bottom:1px solid #313244;overflow-x:auto;flex-shrink:0;';

   workspaceState.files.forEach(function (file, path) {
     var tab = document.createElement('div');
     tab.className = 'plexiscript-tab';
     tab.dataset.path = path;
     tab.style.cssText = 'display:flex;align-items:center;padding:6px 12px;font-size:12px;color:#cdd6f4;background:#1e1e2e;border-right:1px solid #313244;cursor:pointer;user-select:none;white-space:nowrap;gap:6px;';
     if (path === workspaceState.activeFile) {
       tab.style.borderBottom = '2px solid #89b4fa';
       tab.style.background = '#313244';
     }

     var label = document.createElement('span');
     label.className = 'plexiscript-tab-label';
     label.textContent = file.name;
     label.style.flex = '1';
     label.style.overflow = 'hidden';
     label.style.textOverflow = 'ellipsis';

     var closeBtn = document.createElement('button');
     closeBtn.className = 'plexiscript-tab-close';
     closeBtn.textContent = '\u00d7';
     closeBtn.style.cssText = 'background:none;border:none;color:#6c7086;cursor:pointer;font-size:14px;padding:0 2px;line-height:1;flex-shrink:0;';
     closeBtn.setAttribute('data-path', path);

     tab.appendChild(label);
     tab.appendChild(closeBtn);

     tab.addEventListener('click', function () {
       setActiveFile(path);
       renderFileTabs(_tabContainer);
     });

     tabBar.appendChild(tab);
   });

   container.appendChild(tabBar);
   wireTabCloseHandlers(container);
 }

export function updateTabActive(path) {
   if (!_tabContainer) return;
   var tabs = _tabContainer.querySelectorAll('.plexiscript-tab');
   for (var i = 0; i < tabs.length; i++) {
     var tab = tabs[i];
     var tabPath = tab.dataset.path;
     if (tabPath === path) {
       tab.style.borderBottom = '2px solid #89b4fa';
       tab.style.background = '#313244';
     } else {
       tab.style.borderBottom = 'none';
       tab.style.background = '#1e1e2e';
     }
   }
   wireTabCloseHandlers(_tabContainer);
 }

 export function wireTabCloseHandlers(container) {
   if (!container) return;
   container.querySelectorAll('.plexiscript-tab-close').forEach(function (btn) {
     btn.addEventListener('click', function (e) {
       e.stopPropagation();
       var tab = btn.closest('.plexiscript-tab');
       if (!tab) return;
       var path = tab.dataset.path;
       closeFile(path);
       renderFileTabs(_tabContainer);
     });
   });
 }

export function onChange(callback) {
  if (typeof callback === 'function') {
    _changeCallbacks.push(callback);
  }
}

export default {
   state: workspaceState,
   openFile: openFile,
   closeFile: closeFile,
   setActiveFile: setActiveFile,
   getActiveFile: getActiveFile,
   getOpenFiles: getOpenFiles,
   saveFile: saveFile,
   hasUnsavedChanges: hasUnsavedChanges,
   renderFileTabs: renderFileTabs,
   updateTabActive: updateTabActive,
   wireTabCloseHandlers: wireTabCloseHandlers,
   onChange: onChange,
 };
