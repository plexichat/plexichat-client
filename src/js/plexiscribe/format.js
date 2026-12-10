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

import { stripUrlControlChars } from './url-href.js';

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
    } catch {
        // A failed parse must not fall through: the old code swallowed the
        // throw and then read `fragment.lastChild` off an undefined value,
        // which crashed inside the editor. Report failure the way the
        // no-selection path does.
        return false;
    }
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
 * Wrap the selection in an anchor. When nothing is selected, insert `text`
 * (or the URL when omitted) as the visible text instead. Returns true on success.
 */
export function wrapSelectionInLink(url, text) {
    // Strip control characters before validating: the browser URL parser
    // removes TAB/LF/CR from hrefs, so `java\nscript:` would evade the scheme
    // regex below and execute script when the resulting link is clicked.
    var trimmed = stripUrlControlChars(String(url == null ? "" : url).trim());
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
        var label = String(text == null ? "" : text).trim();
        anchor.textContent = label || trimmed;
    }
    // The link opens in a new tab; give it the same visible-to-AT hint as the
    // marks-based link path in editor.js so screen readers announce that fact.
    var newTabHint = document.createElement("span");
    newTabHint.className = "pcx-sr-only";
    newTabHint.textContent = " (opens in a new tab)";
    anchor.appendChild(newTabHint);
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
    } catch {
        // The selection could not be moved into the wrapper; inserting an
        // empty one would silently change the document, so report failure.
        return false;
    }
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
    } catch {
        // See toggleInlineElement: an empty wrapper is not a result.
        return false;
    }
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

/**
 * The currently selected text (empty string when collapsed).
 */
export function getSelectedText() {
    var sel = getSelectionOrNull();
    return sel ? sel.toString() : "";
}

/**
 * Set line spacing on the block containing the selection (single / 1.15 /
 * 1.5 / double, mirroring Word's line-and-paragraph-spacing gallery).
 */
export function setLineSpacing(editorElement, spacing) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var block = getBlockElement(sel.anchorNode, editorElement);
    if (!block) return false;
    block.style.lineHeight = String(spacing == null ? "1" : spacing);
    return true;
}

var INLINE_FORMATTING_SELECTOR = "b, i, u, s, strike, em, strong, sup, sub, font, span[style]";

/**
 * Remove inline formatting from the selection (or the current block when the
 * selection is collapsed), leaving plain text — Word's "Clear All Formatting".
 * Table structure is left untouched.
 */
export function clearInlineFormatting(editorElement) {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var scope;
    if (sel.isCollapsed || !sel.toString()) {
        scope = getBlockElement(sel.anchorNode, editorElement);
    } else {
        var container = sel.getRangeAt(0).commonAncestorContainer;
        scope = container && container.nodeType === 1 ? container : container.parentElement;
    }
    if (!scope) return false;
    var targets = [];
    scope.querySelectorAll(INLINE_FORMATTING_SELECTOR).forEach(function (el) {
        if (el.closest && el.closest("table")) return;
        targets.push(el);
    });
    targets.forEach(function (el) {
        var parent = el.parentNode;
        if (!parent) return;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
    });
    return true;
}

function wrapNode(node, tag) {
    var el = document.createElement(tag);
    el.appendChild(node);
    return el;
}

/**
 * Capture the inline formatting at the caret/selection start for the Format
 * Painter: bold/italic/underline/strike/super/sub plus color/background/font
 * family/size from any wrapping span.
 */
export function copyFormatting() {
    var sel = getSelectionOrNull();
    if (!sel) return null;
    var node = sel.anchorNode;
    var el = node && node.nodeType === 3 ? node.parentElement : node;
    var snap = {
        bold: false,
        italic: false,
        underline: false,
        strikethrough: false,
        sup: false,
        sub: false,
        style: {},
    };
    var cur = el;
    while (cur && cur.nodeType === 1) {
        var tag = cur.tagName.toLowerCase();
        if (tag === "b" || tag === "strong") snap.bold = true;
        else if (tag === "i" || tag === "em") snap.italic = true;
        else if (tag === "u") snap.underline = true;
        else if (tag === "s" || tag === "strike") snap.strikethrough = true;
        else if (tag === "sup") snap.sup = true;
        else if (tag === "sub") snap.sub = true;
        else if (tag === "span" && cur.getAttribute("style")) {
            var cs = window.getComputedStyle(cur);
            if (cs.color) snap.style.color = cs.color;
            if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent") snap.style.backgroundColor = cs.backgroundColor;
            if (cs.fontFamily) snap.style.fontFamily = cs.fontFamily;
            if (cs.fontSize) snap.style.fontSize = cs.fontSize;
        }
        cur = cur.parentElement;
    }
    return snap;
}

/**
 * Apply a formatting snapshot (from copyFormatting) to the current selection.
 */
export function applyFormattingSnapshot(snap) {
    if (!snap) return false;
    var sel = getSelectionOrNull();
    if (!sel || !sel.toString()) return false;
    var range = sel.getRangeAt(0);
    var out = range.extractContents();
    if (snap.sub) out = wrapNode(out, "sub");
    if (snap.sup) out = wrapNode(out, "sup");
    if (snap.strikethrough) out = wrapNode(out, "s");
    if (snap.underline) out = wrapNode(out, "u");
    if (snap.italic) out = wrapNode(out, "i");
    if (snap.bold) out = wrapNode(out, "b");
    if (snap.style && Object.keys(snap.style).length) {
        var span = document.createElement("span");
        Object.assign(span.style, snap.style);
        span.appendChild(out);
        out = span;
    }
    range.insertNode(out);
    range.setStartAfter(out);
    range.collapse(true);
    restoreSelection(sel, range);
    return true;
}

// ---- Table editing --------------------------------------------------------

function getTableFromSelection() {
    var sel = getSelectionOrNull();
    if (!sel) return null;
    var el = sel.anchorNode && sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    while (el && el.nodeType === 1) {
        if (el.tagName.toLowerCase() === "table") return el;
        el = el.parentElement;
    }
    return null;
}

function getCellFromSelection() {
    var sel = getSelectionOrNull();
    if (!sel) return null;
    var el = sel.anchorNode && sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    while (el && el.nodeType === 1) {
        var tag = el.tagName.toLowerCase();
        if (tag === "td" || tag === "th") return el;
        if (tag === "table") return null;
        el = el.parentElement;
    }
    return null;
}

/**
 * Create an empty cell matching `reference`'s tag and header scope.
 *
 * Cloning only the tag name turned a `<th scope="col">` header into a bare
 * `<th>`: a row or column inserted through the header row lost its
 * column-header semantics (WCAG 1.3.1). Carry the scope over with the tag.
 */
function createEmptyCellLike(reference) {
    var c = document.createElement(reference.tagName.toLowerCase());
    var scope = reference.getAttribute("scope");
    if (scope) c.setAttribute("scope", scope);
    c.innerHTML = "<br>";
    return c;
}

/**
 * Insert a row above or below the selected cell's row.
 */
export function insertTableRow(position) {
    var cell = getCellFromSelection();
    if (!cell) return false;
    var row = cell.parentElement;
    var cells = row.querySelectorAll("td, th");
    var newRow = document.createElement("tr");
    for (var i = 0; i < cells.length; i++) {
        newRow.appendChild(createEmptyCellLike(cells[i]));
    }
    if (position === "above") row.parentElement.insertBefore(newRow, row);
    else row.parentElement.insertBefore(newRow, row.nextSibling);
    return true;
}

/**
 * Delete the selected cell's row (removing the whole table when it is the
 * only row).
 */
export function deleteTableRow() {
    var cell = getCellFromSelection();
    if (!cell) return false;
    var row = cell.parentElement;
    var table = row.parentElement;
    if (table.querySelectorAll("tr").length <= 1) {
        table.parentNode.removeChild(table);
        return true;
    }
    row.parentNode.removeChild(row);
    return true;
}

/**
 * Insert a column to the left or right of the selected cell.
 */
export function insertTableColumn(position) {
    var cell = getCellFromSelection();
    if (!cell) return false;
    var cellIndex = Array.prototype.indexOf.call(cell.parentElement.children, cell);
    var table = getTableFromSelection();
    if (!table) return false;
    var rows = table.querySelectorAll("tr");
    for (var i = 0; i < rows.length; i++) {
        var cells = rows[i].querySelectorAll("td, th");
        if (!cells.length) continue;
        var refIndex = Math.min(cellIndex, cells.length - 1);
        var reference = cells[refIndex];
        var newCell = createEmptyCellLike(reference);
        if (position === "left") rows[i].insertBefore(newCell, reference);
        else reference.parentElement.insertBefore(newCell, reference.nextSibling);
    }
    return true;
}

/**
 * Delete the selected cell's column (removing the table when it is the only
 * column).
 */
export function deleteTableColumn() {
    var cell = getCellFromSelection();
    if (!cell) return false;
    var cellIndex = Array.prototype.indexOf.call(cell.parentElement.children, cell);
    var table = getTableFromSelection();
    if (!table) return false;
    var firstRowCells = table.querySelectorAll("tr")[0].querySelectorAll("td, th").length;
    if (firstRowCells <= 1) {
        table.parentNode.removeChild(table);
        return true;
    }
    table.querySelectorAll("tr").forEach(function (row) {
        var cells = row.querySelectorAll("td, th");
        if (cells[cellIndex]) cells[cellIndex].remove();
    });
    return true;
}

/**
 * Delete the selected table entirely.
 */
export function deleteTable() {
    var table = getTableFromSelection();
    if (!table) return false;
    table.parentNode.removeChild(table);
    return true;
}

/**
 * Remove the <a> wrapper around the selection (Word's "Remove Link").
 */
export function unlinkSelection() {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var range = sel.getRangeAt(0);
    var node = range.commonAncestorContainer;
    var root = node && node.nodeType === 1 ? node : node.parentElement;
    if (!root) return false;
    var anchors = [];
    if (root.tagName && root.tagName.toLowerCase() === "a") {
        anchors.push(root);
    } else if (root.querySelectorAll) {
        root.querySelectorAll("a").forEach(function (a) { anchors.push(a); });
    }
    anchors.forEach(function (a) {
        var parent = a.parentNode;
        if (!parent) return;
        while (a.firstChild) parent.insertBefore(a.firstChild, a);
        parent.removeChild(a);
    });
    return true;
}

/**
 * Insert a page-number field ({PAGE}) at the caret. Rendered as "Page N"
 * on-screen by the editor and as a true page counter in print/export.
 */
export function insertPageNumberField() {
    var sel = getSelectionOrNull();
    if (!sel) return false;
    var el = document.createElement("span");
    el.className = "plexiscribe-page-field";
    el.setAttribute("data-field", "page");
    el.textContent = "{PAGE}";
    var range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(el);
    range.setStartAfter(el);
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
    getSelectedText: getSelectedText,
    setLineSpacing: setLineSpacing,
    clearInlineFormatting: clearInlineFormatting,
    copyFormatting: copyFormatting,
    applyFormattingSnapshot: applyFormattingSnapshot,
    insertTableRow: insertTableRow,
    deleteTableRow: deleteTableRow,
    insertTableColumn: insertTableColumn,
    deleteTableColumn: deleteTableColumn,
    deleteTable: deleteTable,
    insertPageNumberField: insertPageNumberField,
    unlinkSelection: unlinkSelection,
    escapeHtml: escapeHtml,
};
