/**
 * Plexichat Shared Artifact Panel
 *
 * Shared base class for all artifact modal editors (whiteboard, plexiscribe,
 * plexiscript). Provides a draggable, resizable modal shell with min/max/restore/
 * close controls and standalone mode detection (pop-out to full window).
 *
 * API contract:
 *   window.ArtifactPanel.createPanel(config)   — create a new panel
 *   window.ArtifactPanel.openPanel(panelId)     — show panel
 *   window.ArtifactPanel.closePanel(panelId)    — hide panel
 *   window.ArtifactPanel.minimizePanel(panelId) — minimize to chip
 *   window.ArtifactPanel.maximizePanel(panelId) — fill viewport
 *   window.ArtifactPanel.restorePanel(panelId)  — restore to normal
 *   window.ArtifactPanel.isMinimized(panelId)
 *   window.ArtifactPanel.isMaximized(panelId)
 *   window.ArtifactPanel.isStandalone(panelId)
 *   window.ArtifactPanel.destroyPanel(panelId)  — tear down + unregister
 *   window.ArtifactPanel.on(event, callback)
 *   window.ArtifactPanel.setStatus(panelId, html)
 *   window.ArtifactPanel.setStatusText(panelId, text)
 *   window.ArtifactPanel.escapeHtml(text)
 *   window.ArtifactPanel.currentUserId()
 *   window.ArtifactPanel.currentUserName()
 *   window.ArtifactPanel.canEdit(artifact)
 *   window.ArtifactPanel.resolveScope(scope)
 */

import { escapeHtml as canonicalEscapeHtml } from './ui/sanitize.js';
import {
  resizeFromDelta,
  resizeDeltaFromKey,
  panelSize,
  labelResizeHandle,
} from './artifact-panel-resize-keyboard.js';

var ArtifactPanel = (function () {
  "use strict";

  var STYLE_ID = "artifact-panel-styles";
  var PANEL_STATE = {
    MINIMIZED: "minimized",
    NORMAL: "normal",
    MAXIMIZED: "maximized",
    STANDALONE: "standalone",
  };

  var panels = new Map();
  // Panels stay in this registry for the lifetime of the page so a closed
  // floating modal can be reopened without losing its editor state. Each
  // entry pins a DOM subtree plus its config/closure graph forever. Callers
  // open panels with fresh ids (one per artifact), so an unbounded Map is a
  // real memory-exhaustion / DoS vector. Cap it and evict the oldest inactive
  // panel before inserting a new one.
  var MAX_PANELS = 24;
  var eventCallbacks = {};
  var styleInjected = false;

  function $(id) {
    return document.getElementById(id);
  }

  // Single writer for both pointer and keyboard resizing: keeps the CSS
  // size and the separator's announced value in lockstep.
  function applyPanelSize(panel, handle, size) {
    panel.style.width = size.width + "px";
    panel.style.height = size.height + "px";
    panel.style.transform = "none";
    if (handle && handle.setAttribute) {
      handle.setAttribute("aria-valuenow", String(size.width));
      handle.setAttribute("aria-valuetext", size.width + " by " + size.height + " pixels");
    }
    return size;
  }

  function hasUnsafeCssText(value) {
    for (var i = 0; i < value.length; i++) {
      var code = value.charCodeAt(i);
      if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
    }
    return false;
  }

  function hasUnsafeUrlText(value) {
    for (var i = 0; i < value.length; i++) {
      var code = value.charCodeAt(i);
      if (code <= 32 || code === 92) return true;
    }
    return false;
  }

  function normalizeSafeUrl(value) {
    var raw = typeof value === 'string' ? value.trim() : '';
    if (!raw || hasUnsafeUrlText(raw)) return '';
    var lower = raw.toLowerCase();
    if (lower.indexOf('http://') === 0 || lower.indexOf('https://') === 0 || lower.indexOf('mailto:') === 0 || (raw.charAt(0) === '/' && raw.charAt(1) !== '/') || raw.charAt(0) === '#') return raw;
    if (lower.indexOf('data:image/png;') === 0 || lower.indexOf('data:image/jpeg;') === 0 || lower.indexOf('data:image/gif;') === 0 || lower.indexOf('data:image/webp;') === 0) return raw;
    return '';
  }

  var SAFE_STYLE_PROPERTIES = {
    'background-color': true,
    'border': true,
    'border-radius': true,
    'color': true,
    'display': true,
    'font-size': true,
    'font-style': true,
    'font-weight': true,
    'height': true,
    'margin': true,
    'max-height': true,
    'max-width': true,
    'opacity': true,
    'padding': true,
    'text-align': true,
    'text-decoration': true,
    'white-space': true,
    'width': true
  };

  function isSafeStyleValue(property, value) {
    if (!/^[a-zA-Z0-9#(),.%\s-]+$/.test(value)) return false;
    if (property === 'opacity') return /^(?:0|1|0?\.[0-9]+)$/.test(value);
    if (property === 'display') return /^(?:block|inline|inline-block|flex|grid|none|table|table-row|table-cell)$/.test(value);
    if (property === 'text-align') return /^(?:left|right|center|justify|start|end)$/.test(value);
    if (property === 'font-weight') return /^(?:normal|bold|bolder|lighter|[1-9]00)$/.test(value);
    if (/^(?:color|background-color)$/.test(property)) return /^(?:#[0-9a-f]{3,8}|rgba?\([0-9.,%\s-]+\)|hsla?\([0-9.,%\s-]+\)|[a-z]+|transparent|currentcolor)$/i.test(value);
    return true;
  }

  function sanitizeInlineStyle(value) {
    if (hasUnsafeCssText(value) || value.includes('\\')) return '';
    var declarations = value.split(';');
    var safe = [];
    for (var i = 0; i < declarations.length; i++) {
      var declaration = declarations[i].trim();
      if (!declaration) continue;
      var separator = declaration.indexOf(':');
      if (separator <= 0) continue;
      var property = declaration.slice(0, separator).trim().toLowerCase();
      var propertyValue = declaration.slice(separator + 1).trim();
      if (!SAFE_STYLE_PROPERTIES[property] || !propertyValue) continue;
      var lowerValue = propertyValue.toLowerCase();
      if (lowerValue.indexOf('url(') !== -1 || lowerValue.indexOf('expression(') !== -1 || lowerValue.indexOf('behavior:') !== -1 || lowerValue.indexOf('-moz-binding') !== -1 || lowerValue.indexOf('@import') !== -1 || lowerValue.indexOf('javascript:') !== -1 || lowerValue.indexOf('vbscript:') !== -1) continue;
      if (/[<>`{}]/.test(propertyValue) || !isSafeStyleValue(property, propertyValue)) continue;
      safe.push(property + ': ' + propertyValue);
    }
    return safe.join('; ');
  }

  function sanitizeHtml(str) {
     if (typeof str !== 'string') return '';
     var doc = new DOMParser().parseFromString(str, 'text/html');
     // Editor toolbars render via ArtifactPanel.createPanel, so the allowlist
     // must include the interactive controls the editors actually emit
     // (buttons, inputs, selects, canvases). These strings are developer-
     // authored, not user content; the sanitizer remains defense-in-depth
     // against a compromised editor bundle, and event-handler attributes are
     // still stripped below.
     var allowedTags = ['p','div','h1','h2','h3','h4','h5','h6','blockquote','pre','code','ul','ol','li','a','img','figure','figcaption','table','thead','tbody','tr','th','td','hr','br','strong','em','b','i','u','s','span','span','mark','button','input','label','select','option','textarea','canvas','fieldset','legend'];
     var allowedAttrs = ['href','src','alt','title','class','style','contenteditable','id','type','value','min','max','step','accept','placeholder','checked','disabled','for','name','role','tabindex','spellcheck','selected','multiple','readonly','width','height','rows','cols','aria-hidden','aria-label','aria-labelledby','aria-expanded','aria-modal','aria-controls','aria-selected','aria-live','aria-valuemin','aria-valuemax','aria-valuenow'];
     var root = doc && doc.body;
     if (!root) {
       root = document.createElement('div');
       root.innerHTML = str;
     }
     var allElements = root.querySelectorAll('*');
     for (var i = 0; i < allElements.length; i++) {
       var el = allElements[i];
       if (!el.parentNode) continue;
       if (allowedTags.indexOf(el.tagName.toLowerCase()) === -1) {
         el.parentNode.removeChild(el);
         continue;
       }
       var attrs = Array.from(el.attributes);
       for (var j = attrs.length - 1; j >= 0; j--) {
         var attrName = attrs[j].name.toLowerCase();
         var isDataAttr = attrName.indexOf('data-') === 0;
         var isAriaAttr = attrName.indexOf('aria-') === 0;
         if (attrName.indexOf('on') === 0 || (!isDataAttr && !isAriaAttr && allowedAttrs.indexOf(attrName) === -1)) {
           el.removeAttribute(attrs[j].name);
         }
       }
       if (el.hasAttribute('style')) {
         var styleValue = sanitizeInlineStyle(el.getAttribute('style') || '');
         if (!styleValue) {
           el.removeAttribute('style');
         } else {
           el.setAttribute('style', styleValue);
         }
       }
       if (el.tagName.toLowerCase() === 'img') {
         var src = el.getAttribute('src');
         var normalizedSrc = normalizeSafeUrl(src);
         if (src && !normalizedSrc) {
           el.removeAttribute('src');
         } else if (src) {
           el.setAttribute('src', normalizedSrc);
         }
       }
       if (el.tagName.toLowerCase() === 'a') {
         var href = el.getAttribute('href');
         var normalizedHref = normalizeSafeUrl(href);
         if (href && !normalizedHref) {
           el.removeAttribute('href');
         } else if (href) {
           el.setAttribute('href', normalizedHref);
         }
       }
     }
     // Use only the sanitized fragment root. Never fall back to
     // documentElement, which could include an entire attacker-controlled
     // document wrapper in the panel.
     return root.innerHTML;
   }

   function escapeHtml(text) {
    return canonicalEscapeHtml(text);
  }

  function currentUserId() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
  }

  function currentUserName() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return "You";
    return me.username || me.display_name || ("User " + currentUserId());
  }

  function canEdit(artifact) {
    // M4 parity: this helper previously returned `true` when
    // AppState.currentUser was missing, so an unknown viewer (or one whose
    // state had not loaded yet) was handed a full edit surface that the
    // backend then rejected with 403 — edit-then-denied. It also ignored the
    // server's per-artifact projection. An unknown viewer must be read-only,
    // and the server's authoritative `my_permissions.can_edit` (computed by
    // the same authorization path that enforces edits) wins when present.
    // Mirrors artifact-editor.js / plexiscribe.js / plexiscript.js /
    // whiteboard.js and resolveArtifactCanDelete in api/artifacts.js.
    //
    // Every grant key below is read from an OWN property only. A polluted
    // Object.prototype that supplies `can_edit` / `artifact.edit` must never
    // fabricate edit rights for a viewer the server did not authorize.
    if (artifact && artifact.my_permissions && typeof artifact.my_permissions === "object") {
      return Object.prototype.hasOwnProperty.call(artifact.my_permissions, "can_edit")
        && artifact.my_permissions.can_edit === true;
    }
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return false; // fail closed: unknown user is never editable
    var myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
    var perms = me.permissions || me.server_permissions || {};
    if (typeof perms === "object"
        && Object.prototype.hasOwnProperty.call(perms, "artifact.edit")
        && perms["artifact.edit"]) return true;
    if (window.AppState && window.AppState.currentServer) {
      var sp = window.AppState.currentServer.permissions;
      if (sp && typeof sp === "object"
          && Object.prototype.hasOwnProperty.call(sp, "artifact.edit")
          && sp["artifact.edit"]) return true;
    }
    return false;
  }

  function resolveScope(scope) {
    if (scope && (scope.conversation_id || scope.server_id || scope.channel_id)) {
      return Object.assign({}, scope);
    }
    var channel = window.AppState && window.AppState.currentChannel;
    var server = window.AppState && window.AppState.currentServer;
    var serverId = server && server.id
      ? server.id
      : channel && channel.server_id;
    var channelType = channel && channel.channel_type;
    var isDM =
      channelType === "dm" ||
      channelType === "group_dm" ||
      channelType === "notes" ||
      !serverId ||
      String(serverId) === "0";
    if (isDM && channel) return { conversation_id: channel.id };
    var out = {};
    if (serverId) out.server_id = serverId;
    if (channel) out.channel_id = channel.id;
    return out;
  }

  function injectStyles() {
    if (styleInjected) return;
    styleInjected = true;
    if ($(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
".artifact-panel{" +
  "position:fixed;" +
  "z-index:var(--z-modal,500);" +
  "display:flex;" +
  "flex-direction:column;" +
  "background:var(--bg-secondary,#16161f);" +
  "border:1px solid var(--border,#2a2a36);" +
  "border-radius:var(--radius-xl,16px);" +
  "box-shadow:0 8px 32px rgba(0,0,0,0.5);" +
  "overflow:hidden;" +
  "min-width:320px;" +
  "min-height:200px;" +
  "width:min(92vw,1100px);" +
  "height:min(88vh,760px);" +
  "top:50%;" +
  "left:50%;" +
  "transform:translate(-50%,-50%);" +
"}" +
".artifact-panel.maximized{" +
  "top:0!important;" +
  "left:0!important;" +
  "width:100vw!important;" +
  "height:100vh!important;" +
  "max-width:none!important;" +
  "max-height:none!important;" +
  "border-radius:0;" +
  "transform:none;" +
"}" +
".artifact-panel.minimized{" +
  "width:200px!important;" +
  "height:48px!important;" +
  "min-width:200px;" +
  "min-height:48px;" +
  "top:auto!important;" +
  "left:auto!important;" +
  "right:16px;" +
  "bottom:16px;" +
  "transform:none;" +
  "border-radius:var(--radius-lg,12px);" +
  "overflow:hidden;" +
"}" +
".artifact-panel.minimized .artifact-panel-body," +
".artifact-panel.minimized .artifact-panel-controls," +
".artifact-panel.minimized .artifact-panel-resize-handle{" +
  "display:none!important;" +
"}" +
".artifact-panel.minimized .artifact-panel-header{" +
  "border-bottom:none;" +
  "padding:0 12px;" +
  "height:100%;" +
  "cursor:pointer;" +
"}" +
".artifact-panel.hidden{display:none!important;}" +
".artifact-panel-header{" +
  "display:flex;" +
  "align-items:center;" +
  "justify-content:space-between;" +
  "padding:8px 12px;" +
  "border-bottom:1px solid var(--border,#2a2a36);" +
  "flex-shrink:0;" +
"}" +
".artifact-panel-drag-handle{" +
  "display:flex;" +
  "align-items:center;" +
  "gap:8px;" +
  "cursor:grab;" +
  "flex:1;" +
  "min-width:0;" +
  "user-select:none;" +
"}" +
".artifact-panel-drag-handle:active{cursor:grabbing;}" +
".artifact-panel-drag-handle i{" +
  "font-size:18px;" +
  "color:var(--accent,#7b6bff);" +
  "flex-shrink:0;" +
"}" +
".artifact-panel-title{" +
  "font-size:var(--text-base,14px);" +
  "font-weight:600;" +
  "color:var(--text-primary,#e6e6f0);" +
  "overflow:hidden;" +
  "text-overflow:ellipsis;" +
  "white-space:nowrap;" +
  "user-select:text;" +
"}" +
".artifact-panel-controls{" +
  "display:flex;" +
  "align-items:center;" +
  "gap:4px;" +
  "flex-shrink:0;" +
"}" +
".artifact-panel-btn{" +
  "display:inline-flex;" +
  "align-items:center;" +
  "justify-content:center;" +
  "width:28px;height:28px;" +
  "border:none;" +
  "border-radius:6px;" +
  "background:transparent;" +
  "color:var(--text-secondary,#b6b6c2);" +
  "cursor:pointer;" +
  "font-size:14px;" +
  "padding:0;" +
  "transition:background 0.15s;" +
"}" +
".artifact-panel-btn:hover{" +
  "background:var(--bg-tertiary,#2a2a36);" +
  "color:var(--text-primary,#e6e6f0);" +
"}" +
".artifact-panel-btn:focus-visible{" +
  "outline:none;" +
  "box-shadow:var(--focus-ring);" +
"}" +
".artifact-panel-btn.artifact-panel-close:hover{" +
  "background:var(--danger,#e44);" +
  "color:#fff;" +
"}" +
".artifact-panel-body{" +
  "flex:1;" +
  "display:flex;" +
  "flex-direction:column;" +
  "min-height:0;" +
  "overflow:hidden;" +
"}" +
".artifact-panel-resize-handle{" +
  "position:absolute;" +
  "width:16px;" +
  "height:16px;" +
  "bottom:0;" +
  "right:0;" +
  "cursor:nwse-resize;" +
  "z-index:10;" +
"}" +
".artifact-panel-resize-handle::after{" +
  "content:'';" +
  "position:absolute;" +
  "right:4px;" +
  "bottom:4px;" +
  "width:8px;height:8px;" +
  "border-right:2px solid var(--border,#4a4a56);" +
  "border-bottom:2px solid var(--border,#4a4a56);" +
"}" +
".artifact-panel-status-bar{" +
  "display:flex;" +
  "align-items:center;" +
  "gap:8px;" +
  "padding:4px 12px;" +
  "border-top:1px solid var(--border,#2a2a36);" +
  "background:var(--bg-tertiary,#12121a);" +
  "font-size:var(--text-xs,11px);" +
  "color:var(--text-muted,#8a8a96);" +
  "flex-shrink:0;" +
"}" +
".artifact-panel-embedded{" +
  "position:relative!important;" +
  "top:auto!important;" +
  "left:auto!important;" +
  "transform:none!important;" +
  "width:100%!important;" +
  "height:100%!important;" +
  "min-width:0!important;" +
  "min-height:0!important;" +
  "max-width:none!important;" +
  "max-height:none!important;" +
  "border:none;" +
  "border-radius:0;" +
  "box-shadow:none;" +
  "overflow:hidden;" +
"}" +
".artifact-panel-embedded .artifact-panel-header," +
".artifact-panel-embedded .artifact-panel-resize-handle{" +
  "display:none!important;" +
"}";
    document.head.appendChild(style);
  }

  function emit(event, data) {
    var cbs = eventCallbacks[event];
    if (cbs) {
      cbs.slice().forEach(function (cb) {
        try { cb(data); } catch (e) { console.warn("ArtifactPanel event cb error:", e); }
      });
    }
  }

  function on(event, callback) {
    if (!eventCallbacks[event]) eventCallbacks[event] = [];
    eventCallbacks[event].push(callback);
    return function () {
      var idx = eventCallbacks[event].indexOf(callback);
      if (idx !== -1) eventCallbacks[event].splice(idx, 1);
    };
  }

   function getPanel(panelId) {
     return panels.get(panelId) || null;
   }

   function getPanelState(panelId) {
     var record = panels.get(panelId);
     if (!record) return null;
     return {
       panelId: panelId,
       state: record.state,
       config: record.config,
       element: record.element,
     };
   }

   // Fully tear a panel down: drop it from the registry and detach its DOM so
   // the element (and every listener/closure it owns) can be collected.
   function destroyPanel(panelId) {
     var record = panels.get(panelId);
     if (!record) return false;
     if (record.standaloneWindow) {
       try { record.standaloneWindow.close(); } catch (e) { /* already closed */ }
       record.standaloneWindow = null;
     }
     if (record.element && record.element.parentNode) {
       record.element.parentNode.removeChild(record.element);
     }
     panels.delete(panelId);
     return true;
   }

   // Map iteration order is insertion order, so the first hidden entry is the
   // least recently created inactive panel. Prefer evicting a closed panel so
   // we never yank an editor the user is actively typing in.
   function evictOldestPanel() {
     var candidate = null;
     panels.forEach(function (record, id) {
       if (candidate !== null) return;
       if (record.element && !record.element.classList.contains("hidden")) return;
       candidate = id;
     });
     if (candidate === null) {
       // Every panel is open; still honour the cap by taking the oldest.
       candidate = panels.keys().next().value;
     }
     if (candidate !== null && candidate !== undefined) destroyPanel(candidate);
   }

  function createPanel(config) {
    if (!config || !config.modalId) return null;
    injectStyles();

    // Embedded panels mount inline inside a caller-provided container (the
    // full-page Suite workspace) instead of floating over the chat. They have
    // no drag/resize/minimize/maximize chrome; the host renders its own
    // header and back/close affordances.
    //
    // Hard guard: the chat transcript must never host a panel, embedded or
    // floating-window chrome alike. If a caller passes a container inside
    // #messages-list, silently degrade to the document.body floating mount.
    function isInsideChatTranscript(node) {
      return !!(
        node &&
        node.closest &&
        node.closest("#messages-list, .messages-list")
      );
    }

    var embedded =
      !!(config.attachTo && config.attachTo.nodeType === 1) &&
      !isInsideChatTranscript(config.attachTo);

    if ($(config.modalId)) {
      var existingRecord = getPanel(config.modalId);
      // If a floating modal for this editor already exists and a workspace now
      // asks to embed it, re-home it into the workspace container.
      if (embedded && existingRecord && existingRecord.element && config.attachTo && existingRecord.element.parentNode !== config.attachTo) {
        existingRecord.embedded = true;
        existingRecord.element.classList.add("artifact-panel-embedded");
        existingRecord.element.classList.remove("hidden");
        existingRecord.element.removeAttribute("aria-hidden");
        // A panel record created for the floating chat modal carries
        // aria-modal="true". Re-homing that retained node inline makes it a
        // non-modal dialog, so mirror the semantic change into ARIA exactly
        // as the freshly-embedded creation branch below does.
        existingRecord.element.setAttribute("aria-modal", "false");
        config.attachTo.appendChild(existingRecord.element);
      }
      return existingRecord;
    }

    var panel = document.createElement("div");
    panel.id = config.modalId;
    panel.className = embedded ? "artifact-panel artifact-panel-embedded" : "artifact-panel hidden";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-hidden", embedded ? "false" : "true");
    panel.setAttribute("aria-modal", embedded ? "false" : "true");
    panel.setAttribute("aria-labelledby", config.modalId + "-title");

    var icon = config.icon || "ph-cube";
    var title = config.title || "Artifact";

    panel.innerHTML =
      '<div class="artifact-panel-header">' +
        '<div class="artifact-panel-drag-handle">' +
          '<i class="ph ' + escapeHtml(icon) + '"></i>' +
          '<span class="artifact-panel-title" role="heading" aria-level="2" id="' + escapeHtml(config.modalId) + '-title">' + escapeHtml(title) + '</span>' +
        '</div>' +
        '<div class="artifact-panel-controls">' +
          '<button class="artifact-panel-btn" data-action="minimize" title="Minimize" aria-label="Minimize"><i class="ph ph-minus"></i></button>' +
          '<button class="artifact-panel-btn" data-action="restore" title="Restore" aria-label="Restore" style="display:none"><i class="ph ph-arrows-in"></i></button>' +
          '<button class="artifact-panel-btn" data-action="maximize" title="Maximize" aria-label="Maximize"><i class="ph ph-arrows-out"></i></button>' +
          '<button class="artifact-panel-btn artifact-panel-close" data-action="close" title="Close" aria-label="Close"><i class="ph ph-x"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="artifact-panel-body">' + sanitizeHtml(config.contentHtml || "") + '</div>' +
      '<div class="artifact-panel-status-bar" id="' + escapeHtml(config.modalId) + '-status-bar" role="status" aria-live="polite"></div>' +
      '<div class="artifact-panel-resize-handle" data-direction="se" role="separator" aria-label="Resize artifact panel"></div>';

    if (embedded) {
      config.attachTo.appendChild(panel);
    } else {
      document.body.appendChild(panel);
    }

     var record = {
       element: panel,
       config: config,
       state: PANEL_STATE.NORMAL,
       embedded: embedded,
       dragData: null,
       resizeData: null,
       prevRect: null,
       standaloneWindow: null,
       _callbacksFired: {},
     };

    // Bound the registry before inserting so the cap always holds, even when
    // callers open a fresh panel id for every artifact they inspect.
    if (panels.size >= MAX_PANELS) evictOldestPanel();
    panels.set(config.modalId, record);

    panel.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-action]");
      if (!btn) return;
      e.stopPropagation();
      var action = btn.getAttribute("data-action");
      if (action === "close") {
        closePanel(config.modalId);
      } else if (action === "minimize") {
        minimizePanel(config.modalId);
        if (typeof config.onMinimize === "function") config.onMinimize();
      } else if (action === "maximize") {
        maximizePanel(config.modalId);
        if (typeof config.onMaximize === "function") config.onMaximize();
      } else if (action === "restore") {
        restorePanel(config.modalId);
        if (typeof config.onRestore === "function") config.onRestore();
      }
    });

    panel.addEventListener("click", function (e) {
      if (record.state === PANEL_STATE.MINIMIZED && !e.target.closest("[data-action]")) {
        restorePanel(config.modalId);
        if (typeof config.onRestore === "function") config.onRestore();
      }
    });

    var dragHandle = panel.querySelector(".artifact-panel-drag-handle");
    if (!embedded && dragHandle) {
      dragHandle.addEventListener("mousedown", function (e) {
        if (record.state === PANEL_STATE.MAXIMIZED || record.state === PANEL_STATE.MINIMIZED) return;
        if (e.button !== 0) return;
        var rect = panel.getBoundingClientRect();
        record.dragData = {
          startX: e.clientX,
          startY: e.clientY,
          origLeft: rect.left,
          origTop: rect.top,
        };

         // A drag fires mousemove far more often than paint. Each run reads
         // layout (offsetWidth / offsetHeight) and writes inline styles, so
         // coalesce a burst into one animation frame; the last event in the
         // burst wins so the panel still lands on the final pointer position.
         var dragFrame = 0;
         var dragClientX = 0;
         var dragClientY = 0;
         var scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
           ? globalThis.requestAnimationFrame.bind(globalThis)
           : (cb) => setTimeout(cb, 0);
         var cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
           ? globalThis.cancelAnimationFrame.bind(globalThis)
           : clearTimeout;
         function applyDrag() {
           if (!record.dragData) return;
           var dx = dragClientX - record.dragData.startX;
           var dy = dragClientY - record.dragData.startY;
           var newLeft = record.dragData.origLeft + dx;
           var newTop = record.dragData.origTop + dy;
           var panelW = panel.offsetWidth;
           var panelH = panel.offsetHeight;
           var minLeft = 50;
           var minTop = 50;
           var maxLeft = window.innerWidth - panelW - 50;
           var maxTop = window.innerHeight - panelH - 50;
           newLeft = Math.max(minLeft, Math.min(newLeft, maxLeft));
           newTop = Math.max(minTop, Math.min(newTop, maxTop));
           panel.style.left = newLeft + "px";
           panel.style.top = newTop + "px";
           panel.style.transform = "none";
         }
         function onMouseMove(me) {
           if (!record.dragData) return;
           dragClientX = me.clientX;
           dragClientY = me.clientY;
           if (dragFrame) return;
           dragFrame = scheduleFrame(function () {
             dragFrame = 0;
             applyDrag();
           });
         }

        function onMouseUp() {
          record.dragData = null;
          if (dragFrame) { try { cancelFrame(dragFrame); } catch (e) {} dragFrame = 0; }
          document.removeEventListener("mousemove", onMouseMove);
          document.removeEventListener("mouseup", onMouseUp);
          document.body.style.userSelect = "";
          document.body.style.cursor = "";
        }

        document.addEventListener("mousemove", onMouseMove);
        document.addEventListener("mouseup", onMouseUp);
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
      });
    }

    var resizeHandle = panel.querySelector(".artifact-panel-resize-handle");
    if (!embedded && resizeHandle) {
      labelResizeHandle(resizeHandle, panelSize(panel, panel.getBoundingClientRect ? panel.getBoundingClientRect() : null));
      resizeHandle.addEventListener("mousedown", function (e) {
        if (record.state !== PANEL_STATE.NORMAL) return;
        if (e.button !== 0) return;
        e.stopPropagation();
        var rect = panel.getBoundingClientRect();
        record.resizeData = {
          startX: e.clientX,
          startY: e.clientY,
          origW: rect.width,
          origH: rect.height,
          origLeft: rect.left,
          origTop: rect.top,
        };

        function onMouseMove(me) {
          if (!record.resizeData) return;
          var dw = me.clientX - record.resizeData.startX;
          var dh = me.clientY - record.resizeData.startY;
          applyPanelSize(panel, resizeHandle, resizeFromDelta(record.resizeData.origW, record.resizeData.origH, dw, dh));
        }

        function onMouseUp() {
          record.resizeData = null;
          document.removeEventListener("mousemove", onMouseMove);
          document.removeEventListener("mouseup", onMouseUp);
          document.body.style.userSelect = "";
        }

        document.addEventListener("mousemove", onMouseMove);
        document.addEventListener("mouseup", onMouseUp);
        document.body.style.userSelect = "none";
      });

      // Keyboard parity: arrow keys nudge width/height through the same
      // clamped size state as the pointer path (Shift = larger step).
      resizeHandle.addEventListener("keydown", function (e) {
        if (record.state !== PANEL_STATE.NORMAL) return;
        var delta = resizeDeltaFromKey(e.key, e.shiftKey);
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        var size = panelSize(panel, panel.getBoundingClientRect ? panel.getBoundingClientRect() : null);
        applyPanelSize(panel, resizeHandle, resizeFromDelta(size.width, size.height, delta.dw, delta.dh));
      });
    }

     if (typeof config.onOpen === "function" && !record._callbacksFired.open) {
       record._callbacksFired.open = true;
       config.onOpen();
     }
     emit("open", { panelId: config.modalId });

    return record;
  }

  function openPanel(panelId) {
    var record = getPanel(panelId);
    if (!record) return;
    record.element.classList.remove("hidden");
    record.element.removeAttribute("aria-hidden");
    if (record.state === PANEL_STATE.MINIMIZED) {
      restorePanel(panelId);
    }
    // The artifact card / Suite "open in window" trigger that opens this
    // body-appended dialog lives outside it in DOM order. Without an explicit
    // move, focus stays on the trigger and keyboard users cannot reach the
    // dialog's controls or dismiss it. Land focus on the named Close control
    // when a floating (non-embedded) panel opens; embedded panels keep their
    // host's focus model.
    if (!record.embedded) {
      var closeBtn = record.element.querySelector(".artifact-panel-close");
      if (closeBtn && typeof closeBtn.focus === "function") closeBtn.focus();
    }
  }

  function closePanel(panelId) {
    var record = getPanel(panelId);
    if (!record) return;
    record.element.classList.add("hidden");
    record.element.setAttribute("aria-hidden", "true");
     if (record.config && typeof record.config.onClose === "function" && !record._callbacksFired.close) {
       record._callbacksFired.close = true;
       record.config.onClose();
     }
     emit("close", { panelId: panelId });
  }

  function minimizePanel(panelId) {
    var record = getPanel(panelId);
    if (!record || record.embedded || record.state === PANEL_STATE.MINIMIZED) return;
    var el = record.element;

    if (record.state === PANEL_STATE.NORMAL) {
      record.prevRect = el.getBoundingClientRect();
    }

    el.style.top = "";
    el.style.left = "";
    el.style.transform = "";

    el.classList.add("minimized");
    el.classList.remove("maximized");
    record.state = PANEL_STATE.MINIMIZED;

    var restoreBtn = el.querySelector('[data-action="restore"]');
    var maxBtn = el.querySelector('[data-action="maximize"]');
    if (restoreBtn) restoreBtn.style.display = "";
    if (maxBtn) maxBtn.style.display = "none";
    if (record.config && typeof record.config.onMinimize === "function") record.config.onMinimize();
    emit("minimize", { panelId: panelId });
  }

  function maximizePanel(panelId) {
    var record = getPanel(panelId);
    if (!record || record.embedded || record.state === PANEL_STATE.MAXIMIZED) return;
    var el = record.element;

    if (record.state === PANEL_STATE.NORMAL) {
      record.prevRect = el.getBoundingClientRect();
    }

    el.classList.add("maximized");
    el.classList.remove("minimized");
    el.style.top = "";
    el.style.left = "";
    el.style.width = "";
    el.style.height = "";
    el.style.transform = "";
    record.state = PANEL_STATE.MAXIMIZED;

    var restoreBtn = el.querySelector('[data-action="restore"]');
    var maxBtn = el.querySelector('[data-action="maximize"]');
    if (restoreBtn) restoreBtn.style.display = "";
    if (maxBtn) maxBtn.style.display = "none";
    if (record.config && typeof record.config.onMaximize === "function") record.config.onMaximize();
    emit("maximize", { panelId: panelId });
  }

  function restorePanel(panelId) {
    var record = getPanel(panelId);
    if (!record || record.embedded || record.state === PANEL_STATE.NORMAL) return;
    var el = record.element;

    el.classList.remove("minimized", "maximized");
    record.state = PANEL_STATE.NORMAL;

    if (record.prevRect) {
      el.style.width = record.prevRect.width + "px";
      el.style.height = record.prevRect.height + "px";
      el.style.left = record.prevRect.left + "px";
      el.style.top = record.prevRect.top + "px";
      el.style.transform = "none";
    } else {
      el.style.width = "";
      el.style.height = "";
      el.style.top = "50%";
      el.style.left = "50%";
      el.style.transform = "translate(-50%, -50%)";
    }

    var restoreBtn = el.querySelector('[data-action="restore"]');
    var maxBtn = el.querySelector('[data-action="maximize"]');
    if (restoreBtn) restoreBtn.style.display = "none";
    if (maxBtn) maxBtn.style.display = "";
    if (record.config && typeof record.config.onRestore === "function") record.config.onRestore();
    emit("restore", { panelId: panelId });
  }

  function isMinimized(panelId) {
    var record = getPanel(panelId);
    return record && record.state === PANEL_STATE.MINIMIZED;
  }

  function isMaximized(panelId) {
    var record = getPanel(panelId);
    return record && record.state === PANEL_STATE.MAXIMIZED;
  }

  function isStandalone(panelId) {
    var record = getPanel(panelId);
    return record && record.state === PANEL_STATE.STANDALONE;
  }

  function setStatus(panelId, html) {
    var bar = $(panelId + "-status-bar");
    // This public API accepts an HTML string, so it is a live-markup sink.
    // Route it through the same allowlist sanitizer used for panel content:
    // callers' status strings often embed server-supplied error messages, and
    // an <img onerror>/<script>/javascript: payload must never become
    // executable just because it reached the status bar. Benign markup
    // (spans, classes) survives; setStatusText stays the plain-text variant.
    if (bar) bar.innerHTML = sanitizeHtml(String(html == null ? "" : html));
  }

  function setStatusText(panelId, text) {
    var bar = $(panelId + "-status-bar");
    if (bar) bar.textContent = text;
  }

  function init() {
    injectStyles();
  }

   return {
     init: init,
     createPanel: createPanel,
     openPanel: openPanel,
     closePanel: closePanel,
     minimizePanel: minimizePanel,
     maximizePanel: maximizePanel,
     restorePanel: restorePanel,
     isMinimized: isMinimized,
     isMaximized: isMaximized,
     isStandalone: isStandalone,
     getPanelState: getPanelState,
     on: on,
     destroyPanel: destroyPanel,
     setStatus: setStatus,
     setStatusText: setStatusText,
     escapeHtml: escapeHtml,
     currentUserId: currentUserId,
     currentUserName: currentUserName,
     canEdit: canEdit,
     resolveScope: resolveScope,
   };
})();

window.ArtifactPanel = ArtifactPanel;

export { ArtifactPanel };
