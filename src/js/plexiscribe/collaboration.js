import { stringifySnowflakeIds } from '../snowflakes.js';
import { sanitizeCssValue, sanitizeStyles, sanitizeStyleAssignment } from './document.js';

// A remote full-content sync / replace-all payload is influenced by another
// collaborator (or a forged snapshot). Bound the number of blocks it may
// create so a crafted payload cannot flood the DOM with millions of nodes.
const MAX_SYNC_BLOCKS = 5000;

var pendingOps = [];
var wsConnection = null;
var opCounter = 0;

function ensureWebSocket() {
    if (wsConnection && wsConnection.readyState === WebSocket.OPEN) return wsConnection;
    if (typeof window.WebSocketManager === "object" &&
        typeof window.WebSocketManager.getConnection === "function") {
        wsConnection = window.WebSocketManager.getConnection();
        return wsConnection;
    }
    return null;
}

function currentUserId() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
}

function handleRemoteOp(op) {
    if (!op || !op.op_type) return false;

    var editorEl = findEditorElement();
    if (!editorEl) return false;

    switch (op.op_type) {
        case "insert_text":
            return applyInsertOp(editorEl, op);
        case "delete_text":
            return applyDeleteOp(editorEl, op);
        case "format_text":
            return applyFormatOp(editorEl, op);
        case "replace_all":
            return applyReplaceAllOp(editorEl, op);
        default:
            return false;
    }
}

function findEditorElement() {
    var modal = document.getElementById("plexiscribe-modal");
    if (modal) return modal.querySelector(".plexiscribe-editor");
    return document.querySelector(".plexiscribe-editor");
}

function applyInsertOp(editorEl, op) {
    if (!op.blockIndex && op.blockIndex !== 0) return false;
    var blocks = editorEl.childNodes;
    if (op.blockIndex >= blocks.length) return false;

    var node = blocks[op.blockIndex];
    if (node.nodeType === 3) {
        var textNode = node;
        var offset = op.offset != null ? op.offset : textNode.length;
        var text = op.text || "";
        textNode.insertData(offset, text);
    } else if (node.nodeType === 1) {
        var existingText = node.textContent || "";
        var offset = op.offset != null ? op.offset : existingText.length;
        var text = op.text || "";
        node.textContent = existingText.substring(0, offset) + text + existingText.substring(offset);
    }
    return true;
}

function applyDeleteOp(editorEl, op) {
    if (!op.blockIndex && op.blockIndex !== 0) return false;
    var blocks = editorEl.childNodes;
    if (op.blockIndex >= blocks.length) return false;

    var node = blocks[op.blockIndex];
    if (node.nodeType === 3) {
        var textNode = node;
        var offset = op.offset != null ? op.offset : 0;
        var length = op.length != null ? op.length : 1;
        textNode.deleteData(offset, length);
    } else if (node.nodeType === 1) {
        var existingText = node.textContent || "";
        var offset = op.offset != null ? op.offset : 0;
        var length = op.length != null ? op.length : 1;
        node.textContent = existingText.substring(0, offset) + existingText.substring(offset + length);
    }
    return true;
}

function applyFormatOp(editorEl, op) {
    if (!op.blockIndex && op.blockIndex !== 0) return false;
    var blocks = editorEl.childNodes;
    if (op.blockIndex >= blocks.length) return false;

    var node = blocks[op.blockIndex];
    if (node.nodeType === 1) {
        // Remote ops are attacker-influenced: never assign `op.property` /
        // `op.value` straight to the style object. Route them through the same
        // allowlist + CSS scrubbing the full-content sync path uses, so a
        // `cssText`, `backgroundImage: url(...)` or `__proto__` op is refused.
        var safe = sanitizeStyleAssignment(op.property, op.value);
        if (!safe) return false;
        node.style[safe.property] = safe.value;
        if (safe.property === "fontWeight" && safe.value === "normal") {
            node.style.removeProperty("fontWeight");
        }
    }
    return true;
}

 function decodeUrlEntitiesOnce(value) {
      // Decode numeric (&#106; &#x6A;) and common named (&colon; &Tab; ...)
      // entities once so an encoded scheme (&#x6A;avascript:) cannot evade the
      // scheme check below. getAttribute() already decodes single-encoded
      // entities; this also covers direct isSafeUrl() callers and
      // double-encoded input.
      return String(value).replace(/&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]+));/g, function (m, dec, hex, named) {
          var code;
          if (dec) {
              code = parseInt(dec, 10);
          } else if (hex) {
              code = parseInt(hex, 16);
          } else {
              var table = { amp: 38, lt: 60, gt: 62, quot: 34, apos: 39, colon: 58, semi: 59, sol: 47, NewLine: 10, Tab: 9 };
              if (Object.prototype.hasOwnProperty.call(table, named)) code = table[named];
              else return m;
          }
          if (!isFinite(code) || code < 0 || code > 1114111) return m;
          try {
              return String.fromCodePoint(code);
          } catch {
              return m;
          }
      });
 }

 function isSafeUrl(value) {
      // M1 strict allowlist for collaborator-supplied URLs: only http://,
      // https://, and safe same-document/same-origin references (empty, #,
      // single-slash /path). Everything else — javascript:, data:,
      // vbscript:, blob:, file:, mailto:, protocol-relative //host,
      // backslash tricks, and other scheme-less opaque strings — is rejected.
      if (typeof value !== "string") return false;
      var v = decodeUrlEntitiesOnce(value);
      // Browsers strip ASCII tab/LF/CR inside URLs, so remove them before the
      // scheme check (defeats `java\tscript:` smuggling).
      v = v.replace(/[\t\n\r]/g, "");
      // Strip leading/trailing whitespace and C0 controls (defeats padded
      // `   javascript:` and control-char bypasses) via char codes rather
      // than a control-character regex. Case is preserved: the scheme
      // comparison below is case-insensitive.
      var start = 0;
      var end = v.length;
      while (start < end && v.charCodeAt(start) <= 32) start++;
      while (end > start && v.charCodeAt(end - 1) <= 32) end--;
      v = v.slice(start, end);
      if (v === "") return true;
      var scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(v);
      if (scheme) {
          var name = scheme[1].toLowerCase();
          return name === "http" || name === "https";
      }
      var first = v.charAt(0);
      if (first === "#") return true;
      if (first === "/") return v.charAt(1) !== "/" && v.charAt(1) !== "\\";
      return false;
 }

 function sanitizeStyleAttribute(value) {
     // Remote full-content sync writes sanitizeHtml() output straight to
     // innerHTML, and `style` is an allowed attribute. Without scrubbing its
     // value a peer (or forged gateway frame) can smuggle a url() tracking
     // beacon, an expression() payload or a javascript: reference into another
     // user's document — the exact sinks every other style path here refuses.
     // Parse declarations individually, allowlist the property name and run the
     // value through the canonical scrubber; drop anything unsafe (fail closed)
     // rather than trying to escape it.
     var declarations = String(value == null ? "" : value).split(";");
     var out = [];
     for (var i = 0; i < declarations.length; i++) {
         var decl = declarations[i];
         var colon = decl.indexOf(":");
         if (colon === -1) continue;
         var prop = decl.slice(0, colon).trim().toLowerCase();
         // CSS property names are ASCII letters/hyphens only. This also keeps
         // `__proto__`-style keys and extra-declaration tricks out.
         if (!/^[a-z-]+$/.test(prop)) continue;
         var cleaned = sanitizeCssValue(decl.slice(colon + 1));
         if (!cleaned) continue;
         out.push(prop + ":" + cleaned);
     }
     return out.join(";");
 }

 function sanitizeHtml(html) {
     if (typeof html !== 'string') return '';
     var doc = new DOMParser().parseFromString(html, 'text/html');
     var allowedTags = ['p','div','h1','h2','h3','h4','h5','h6','blockquote','pre','code','ul','ol','li','a','img','figure','figcaption','table','thead','tbody','tr','th','td','hr','br','strong','em','b','i','u','s','span'];
      var allowedAttrs = ['href','src','alt','title','class','style','data-block-index','data-block-type','contentEditable'];
      // Scope to body descendants only: the document element, head, and body
      // themselves are not content and must never be removed (removing <html>
      // detaches the tree and leaves doc.body null).
      var allElements = doc.body.querySelectorAll('*');
     for (var i = 0; i < allElements.length; i++) {
         var el = allElements[i];
         if (allowedTags.indexOf(el.tagName.toLowerCase()) === -1) {
             el.parentNode.removeChild(el);
             continue;
         }
         var attrs = Array.from(el.attributes);
         for (var j = attrs.length - 1; j >= 0; j--) {
             var attrName = attrs[j].name.toLowerCase();
             if (attrName.startsWith('on') || allowedAttrs.indexOf(attrName) === -1) {
                 el.removeAttribute(attrs[j].name);
             } else if (attrName === 'style') {
                 // `style` is an allowed attribute, but remote HTML is untrusted:
                 // scrub scriptable CSS out of its value before it reaches innerHTML.
                 var cleanedStyle = sanitizeStyleAttribute(el.getAttribute(attrs[j].name));
                 if (!cleanedStyle) {
                     el.removeAttribute(attrs[j].name);
                 } else {
                     el.setAttribute(attrs[j].name, cleanedStyle);
                 }
             }
         }
          if (el.tagName.toLowerCase() === 'a') {
              var href = el.getAttribute('href');
              // M1: strict allowlist — strip the attribute when the URL is
              // not http(s) or a safe relative reference (never just escape:
              // a clickable javascript:/data: href is stored XSS).
              if (href != null && !isSafeUrl(href)) {
                  el.removeAttribute('href');
              }
          }
          if (el.tagName.toLowerCase() === 'img') {
              var src = el.getAttribute('src');
              // M1: same strict allowlist as links; data:/blob: are rejected
              // even for images (SVG payloads, MIME confusion).
              if (src != null && !isSafeUrl(src)) {
                  el.parentNode.removeChild(el);
              }
          }
     }
     return doc.body.innerHTML;
 }

 function applyReplaceAllOp(editorEl, op) {
     if (!editorEl) return false;

     if (typeof op.fullContent === 'string') {
         editorEl.innerHTML = sanitizeHtml(op.fullContent);
     } else if (op.fullContent && op.fullContent.blocks) {
         setContentFromBlocks(editorEl, op.fullContent);
     } else if (op.fullContent && op.fullContent.document && op.fullContent.document.content_html) {
         editorEl.innerHTML = sanitizeHtml(op.fullContent.document.content_html);
     } else {
         return false;
     }
     return true;
}

function setContentFromBlocks(editorEl, doc) {
    editorEl.innerHTML = "";
    if (!doc || !Array.isArray(doc.blocks) || !doc.blocks.length) return;

    doc.blocks.slice(0, MAX_SYNC_BLOCKS).forEach(function (block, index) {
        if (!block || typeof block !== "object") return;
        var tag = blockTypeToTag(block.type);
        var el = document.createElement(tag);
        el.textContent = typeof block.content === "string" ? block.content : "";
        el.setAttribute("data-block-index", String(index));
        el.setAttribute("data-block-type",
            typeof block.type === "string" ? block.type.slice(0, 64) : "paragraph");
        el.contentEditable = "true";
        // Mirror the local load path: only known style keys survive and every
        // value is stripped of scriptable CSS (url()/expression()/javascript:).
        // Copying arbitrary keys straight into el.style used to let a remote
        // op set style.cssText or smuggle a url()-based payload.
        var styles = sanitizeStyles(block.styles);
        Object.keys(styles).forEach(function (key) {
            el.style[key] = styles[key];
        });
        editorEl.appendChild(el);
    });
}

function blockTypeToTag(type) {
    switch (type) {
        case "heading1": return "h1";
        case "heading2": return "h2";
        case "heading3": return "h3";
        case "heading4": return "h4";
        case "heading5": return "h5";
        case "heading6": return "h6";
        case "blockquote": return "blockquote";
        case "code_block": return "pre";
        case "list_item": return "li";
        case "checklist_item": return "li";
        case "horizontal_rule": return "hr";
        default: return "p";
    }
}

function handleRemoteSync(fullContent) {
     var editorEl = findEditorElement();
     if (!editorEl) return false;
     if (!fullContent) return false;

     if (typeof fullContent === 'string') {
         editorEl.innerHTML = sanitizeHtml(fullContent);
     } else if (fullContent.blocks) {
         setContentFromBlocks(editorEl, fullContent);
     } else if (fullContent.document && fullContent.document.content_html) {
         editorEl.innerHTML = sanitizeHtml(fullContent.document.content_html);
     } else if (fullContent.content_html) {
         editorEl.innerHTML = sanitizeHtml(fullContent.content_html);
     } else {
         return false;
     }

     return true;
}

function broadcastDelta(delta) {
    // Resolve the active artifact: the manager owns state.artifactId; the
    // legacy standalone entry keeps its own connection fallback.
    var artifactId = null;
    if (typeof window.PlexiscribeManager === "object" &&
        typeof window.PlexiscribeManager.getArtifactId === "function") {
        artifactId = window.PlexiscribeManager.getArtifactId();
    }
    if (artifactId == null) return false;

    var op = {
        op_id: opCounter++,
        op_type: delta.op_type || "insert_text",
        blockIndex: delta.blockIndex != null ? delta.blockIndex : 0,
        offset: delta.offset != null ? delta.offset : 0,
        text: delta.text || "",
        length: delta.length || 0,
        actorId: currentUserId(),
        timestamp: Date.now(),
    };

    pendingOps.push(op);
    if (pendingOps.length > 100) pendingOps.shift();

    // M2 fix: legacy deltas were shipped as bare ``{type:"plexiscribe_op"}``
    // JSON with no gateway opcode, so the server dispatcher dropped them and
    // edits silently went nowhere. Wrap the op in the ARTIFACT_OP (62) frame
    // the gateway relays (the same fabric the whiteboard and the main
    // PlexiScribe manager use). Prefer the manager's sendArtifactOp helper;
    // fall back to a raw ARTIFACT_OP frame when it is unavailable.
    if (typeof window.WebSocketManager === "object" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
        window.WebSocketManager.sendArtifactOp(artifactId, op.op_type, op);
        return true;
    }

    if (!wsConnection) {
        wsConnection = ensureWebSocket();
    }
    if (!wsConnection || wsConnection.readyState !== WebSocket.OPEN) return false;

    wsConnection.send(JSON.stringify(stringifySnowflakeIds({ op: 62, d: { artifact_id: artifactId, op: op } })));
    return true;
}

 export {
    handleRemoteOp,
    handleRemoteSync,
    broadcastDelta,
    pendingOps,
    ensureWebSocket,
    isSafeUrl,
    sanitizeHtml,
    MAX_SYNC_BLOCKS,
};