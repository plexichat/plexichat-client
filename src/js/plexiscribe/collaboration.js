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
    if (node.nodeType === 1 && op.property) {
        node.style[op.property] = op.value != null ? op.value : "";
        if (op.property === "fontWeight" && op.value === "normal") {
            node.style.removeProperty("fontWeight");
        }
    }
    return true;
}

function sanitizeHtml(html) {
     if (typeof html !== 'string') return '';
     var doc = new DOMParser().parseFromString(html, 'text/html');
     var allowedTags = ['p','div','h1','h2','h3','h4','h5','h6','blockquote','pre','code','ul','ol','li','a','img','figure','figcaption','table','thead','tbody','tr','th','td','hr','br','strong','em','b','i','u','s','span'];
     var allowedAttrs = ['href','src','alt','title','class','style','data-block-index','data-block-type','contentEditable'];
     var allElements = doc.querySelectorAll('*');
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
             }
         }
         if (el.tagName.toLowerCase() === 'a') {
             var href = el.getAttribute('href');
             if (href) {
                 var hv = href.trim();
                 // Only allow http, https, mailto, and safe relative (#, /). Reject javascript:, data:, vbscript:, and un-schemed host strings.
                 var isAllowed = /^(https?:\/\/|mailto:|\/|#)/i.test(hv);
                 var hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(hv);
                 if (/^javascript:/i.test(hv) || /^data:/i.test(hv) || /^vbscript:/i.test(hv)) {
                     el.removeAttribute('href');
                 } else if (hasScheme && !isAllowed) {
                     el.removeAttribute('href');
                 } else if (!hasScheme && !isAllowed && hv !== '') {
                     // Un-schemed string like "example.com" or "www.evil" – strip to prevent scheme-confusion bypass
                     el.removeAttribute('href');
                 }
             }
         }
         if (el.tagName.toLowerCase() === 'img') {
             var src = el.getAttribute('src');
             if (src && !/^https?:\/\//i.test(src) && !/^\//i.test(src) && !/^data:image\//i.test(src)) {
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
    if (!doc || !doc.blocks || !doc.blocks.length) return;

    doc.blocks.forEach(function (block, index) {
        var tag = blockTypeToTag(block.type);
        var el = document.createElement(tag);
        el.textContent = block.content || "";
        el.setAttribute("data-block-index", String(index));
        el.setAttribute("data-block-type", block.type);
        el.contentEditable = "true";
        if (block.styles) {
            Object.keys(block.styles).forEach(function (key) {
                el.style[key] = block.styles[key];
            });
        }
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
    if (!wsConnection) {
        wsConnection = ensureWebSocket();
    }
    if (!wsConnection || wsConnection.readyState !== WebSocket.OPEN) return false;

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

    var message = JSON.stringify({ type: "plexiscribe_op", payload: op });
    wsConnection.send(message);
    return true;
}

export {
    handleRemoteOp,
    handleRemoteSync,
    broadcastDelta,
    pendingOps,
    ensureWebSocket,
};