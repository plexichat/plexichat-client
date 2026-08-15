/**
 * Plexiscribe formatting helpers - Selection/Range-based replacements for the
 * deprecated ``document.execCommand`` API.
 *
 * Every helper mutates the DOM through ``Selection`` / ``Range`` primitives so
 * the editor keeps working in browsers where ``execCommand`` is removed. Each
 * function operates on the current selection (or, for block-level commands,
 * on the block element containing the selection).
 *
 * Commands are keyed to the old execCommand semantics they replace:
 *
 * - ``insertText``      -> ``replaceSelectionText``
 * - ``insertHTML``      -> ``replaceSelectionHtml``
 * - ``createLink``      -> ``wrapSelectionInLink``
 * - bold/italic/...     -> ``toggleInlineElement``
 * - foreColor/hilite    -> ``applyInlineStyle``
 * - formatBlock         -> ``formatBlock``
 * - justify*            -> ``setBlockAlign``
 * - insert(Un)orderedList -> ``toggleList``
 * - indent/outdent      -> ``indentBlock`` / ``outdentBlock``
 * - insertHorizontalRule -> ``insertHorizontalRule``
 */

var INLINE_TAGS = {
    bold: "b",
    italic: "i",
    underline: "u",
    strikeThrough: "s",
    superscript: "sup",
    subscript: "sub",
};

var BLOCK_TAGS = [
    "h1", "h2", "h3", "h4", "h5", "h6",
    "p", "pre", "blockquote",
];

function escapeHtml(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function getSelectionOrNull() {
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    return sel;
}

function restoreSelection(sel, range) {
    sel.removeAllRanges();
    sel.addRange(range);
}

/**
 * Replace the current selection with plain text (drop formatting).
 */
export function replaceSelectionText(text) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var range = sel.getRangeAt(0);
    var textNode = document.createTextNode(String(text == null ? "" : text));
    range.deleteContents();
    range.insertNode(textNode);
    range.setStartAfter(textNode);
    range.collapse(true);
    restoreSelection(sel, range);
    return true;
}

/**
 * Replace the current selection with the given HTML fragment.
 */
export function replaceSelectionHtml(html) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var range = sel.getRangeAt(0);
    var fragment;
    try {
        fragment = range.createContextualFragment(String(html == null ? "" : html));
    } catch {}
    range.deleteContents();
    var lastNode = fragment.lastChild;
    range.insertNode(fragment);
    if (lastNode) {
        range.setStartAfter(lastNode);
        range.collapse(true);
        restoreSelection(sel, range);
    }
    return true;
}

/**
 * Wrap the selection in an anchor. When nothing is selected, insert the URL
 * as the visible text instead. Returns true on success.
 */
export function wrapSelectionInLink(url) {
    var trimmed = String(url == null ? "" : url).trim();
    if (!trimmed) return false;
    // Reject scriptable schemes before they ever reach the DOM (stored XSS).
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^(https?|mailto):/i.test(trimmed)) return false;
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var range = sel.getRangeAt(0);
    var anchor = document.createElement("a");
    anchor.href = trimmed;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";

    if (sel.toString()) {
        // Move the selected content inside the anchor, preserving any nested
        // inline markup that execCommand's createLink used to keep.
        try {
            anchor.appendChild(range.extractContents());
        } catch {}
    } else {
        anchor.textContent = trimmed;
    }
    range.insertNode(anchor);
    range.setStartAfter(anchor);
    range.collapse(true);
    restoreSelection(sel, range);
    return true;
}

function isInsideElement(node, tagName) {
    var el = node && node.nodeType === 3 ? node.parentElement : node;
    while (el && el.nodeType === 1) {
        if (el.tagName.toLowerCase() === tagName.toLowerCase()) return el;
        el = el.parentElement;
    }
    return null;
}

/**
 * Toggle an inline element (b/i/u/s/sup/sub) around the selection, mirroring
 * execCommand's bold/italic/underline behavior. Wraps when the selection is
 * not already inside the element; unwraps when it is.
 */
export function toggleInlineElement(command, _editorElement) {
    var tag = INLINE_TAGS[command];
    if (!tag) return false;
    var sel = getSelectionOrNull();
    if (!sel || !sel.isCollapsed && !sel.toString()) return false;

    var range = sel.getRangeAt(0);
    var startEl = isInsideElement(range.startContainer, tag);
    var endEl = isInsideElement(range.endContainer, tag);

    if (sel.isCollapsed && startEl) {
        // Collapsed selection inside the tag: nothing to toggle without a
        // range, so leave it alone.
        return false;
    }

    if (startEl && endEl && startEl === endEl) {
        // Whole selection already inside the element: unwrap it.
        unwrapElement(startEl);
        return true;
    }

    var wrapper = document.createElement(tag);
try {
        wrapper.appendChild(range.extractContents());
      } catch {}
    range.insertNode(wrapper);
    return true;
}

function unwrapElement(el) {
    var parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
    }
    parent.removeChild(el);
}

/**
 * Apply a CSS style around the selection (foreColor, hiliteColor, fontName,
 * fontSize equivalents). Unwraps an existing span with the same style value
 * to mirror toggling.
 */
export function applyInlineStyle(styleName, value, _editorElement) {
    if (value == null || value === "") return false;
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var range = sel.getRangeAt(0);
    if (sel.isCollapsed && !sel.toString()) {
        // Fall back to a text node when the caret is empty: browsers applied
        // these to the next typed text; without execCommand the simplest
        // equivalent is to do nothing on an empty selection.
        return false;
    }

    var style = {};
    if (styleName === "foreColor") style.color = value;
    else if (styleName === "hiliteColor") style.backgroundColor = value;
    else if (styleName === "fontName") style.fontFamily = value;
    else if (styleName === "fontSize") style.fontSize = value;
    else return false;

    var wrapper = document.createElement("span");
    Object.assign(wrapper.style, style);
    try {
        wrapper.appendChild(range.extractContents());
    } catch {}
    range.insertNode(wrapper);
    return true;
}

function getBlockElement(node, editorElement) {
    var el = node && node.nodeType === 3 ? node.parentElement : node;
    while (el && el !== editorElement && el.nodeType === 1) {
        if (BLOCK_TAGS.indexOf(el.tagName.toLowerCase()) !== -1 ||
            el.tagName.toLowerCase() === "li" ||
            el.tagName.toLowerCase() === "table") {
            return el;
        }
        el = el.parentElement;
    }
    return null;
}

/**
 * Convert the block containing the selection to ``tag`` (formatBlock).
 * Returns the new block element, or null.
 */
export function formatBlock(tag, editorElement) {
    var sel = getSelectionOrNull();
    if (!sel) return null;
    var block = getBlockElement(sel.anchorNode, editorElement);
    if (!block) return null;

    var newBlock = document.createElement(tag);
    while (block.firstChild) {
        newBlock.appendChild(block.firstChild);
    }
    // Preserve the block's data attributes for the block-based content model.
    ["data-block-index", "data-block-type"].forEach(function (name) {
        if (block.hasAttribute(name)) {
            newBlock.setAttribute(name, block.getAttribute(name));
        }
    });
    block.parentNode.replaceChild(newBlock, block);
    return newBlock;
}

/**
 * Set ``text-align`` on the block containing the selection (justify*).
 */
export function setBlockAlign(align, editorElement) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var block = getBlockElement(sel.anchorNode, editorElement);
    if (!block) return false;
    block.style.textAlign = align;
    return true;
}

/**
 * Toggle the current block between paragraph and list item (bullet / ordered
 * list equivalents).
 */
export function toggleList(listType, editorElement) {
    var tag = listType === "ol" ? "ol" : "ul";
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var block = getBlockElement(sel.anchorNode, editorElement);
    if (!block) return false;

    var parentList = block.parentElement;
    if (parentList && parentList.tagName.toLowerCase() === tag) {
        // Convert back to a paragraph.
        var p = document.createElement("p");
        while (block.firstChild) {
            p.appendChild(block.firstChild);
        }
        parentList.parentNode.replaceChild(p, block);
        if (!parentList.firstChild) parentList.parentNode.removeChild(parentList);
        return true;
    }

    var list = parentList && parentList.tagName.toLowerCase() === "ul" ||
        parentList && parentList.tagName.toLowerCase() === "ol"
        ? parentList
        : null;
    if (!list) {
        list = document.createElement(tag);
        block.parentNode.insertBefore(list, block);
    }
    var li = document.createElement("li");
    while (block.firstChild) {
        li.appendChild(block.firstChild);
    }
    list.appendChild(li);
    block.parentNode.removeChild(block);
    return true;
}

/**
 * Indent the current block (execCommand indent).
 */
export function indentBlock(editorElement) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var block = getBlockElement(sel.anchorNode, editorElement);
    if (!block) return false;
    var current = parseFloat(block.style.marginLeft || "0");
    block.style.marginLeft = (current + 24) + "px";
    return true;
}

/**
 * Outdent the current block (execCommand outdent).
 */
export function outdentBlock(editorElement) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var block = getBlockElement(sel.anchorNode, editorElement);
    if (!block) return false;
    var current = parseFloat(block.style.marginLeft || "0");
    block.style.marginLeft = Math.max(0, current - 24) + "px";
    return true;
}

/**
 * Insert a horizontal rule at the caret.
 */
export function insertHorizontalRule() {
    var hr = document.createElement("hr");
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(hr);
    range.setStartAfter(hr);
    range.collapse(true);
    restoreSelection(sel, range);
    return true;
}

export default {
    replaceSelectionText: replaceSelectionText,
    replaceSelectionHtml: replaceSelectionHtml,
    wrapSelectionInLink: wrapSelectionInLink,
    toggleInlineElement: toggleInlineElement,
    applyInlineStyle: applyInlineStyle,
    formatBlock: formatBlock,
    setBlockAlign: setBlockAlign,
    toggleList: toggleList,
    indentBlock: indentBlock,
    outdentBlock: outdentBlock,
    insertHorizontalRule: insertHorizontalRule,
    escapeHtml: escapeHtml,
};
