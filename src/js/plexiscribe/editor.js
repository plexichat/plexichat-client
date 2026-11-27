const BLOCK_TYPES = [
    "paragraph", "heading1", "heading2", "heading3", "heading4", "heading5", "heading6",
    "blockquote", "code_block", "list_item", "checklist_item", "image", "table", "horizontal_rule",
];

import { normalizeMarks, visibleMarks } from './ot.js';
import { buildNoteReferenceHtml, sanitizeNoteValue } from './notes.js';
import { stripUrlControlChars } from './url-href.js';
import { sanitizeExportedHtml } from './export-sanitize.js';

const DEFAULT_BLOCKS = [
    { id: "doc-title", type: "heading1", content: "Untitled Document", styles: { fontSize: 32, fontWeight: 700, lineHeight: 1.2, alignment: "left", fontFamily: "Playfair Display" } },
    { id: "doc-body", type: "paragraph", content: "Start writing...", styles: { fontSize: 12, fontWeight: 400, lineHeight: 1.6, alignment: "left", fontFamily: "Inter" } },
];

let _blockIdCounter = 0;

function nextBlockId() {
    _blockIdCounter += 1;
    return (
        "blk-" +
        Date.now().toString(36) +
        "-" +
        _blockIdCounter +
        "-" +
        Math.random().toString(36).slice(2, 8)
    );
}

function blockIdFor(block) {
    return block && block.id ? String(block.id) : nextBlockId();
}

function blockTag(type) {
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
        case "image": return "figure";
        case "table": return "table";
        default: return "p";
    }
}

function imageBlockAlt(block) {
    var explicit = typeof block.alt === "string" ? block.alt.trim() : "";
    if (explicit) return explicit.slice(0, 500);
    var caption = typeof block.caption === "string" ? block.caption.trim() : "";
    if (caption) return caption.slice(0, 500);
    return "Document image";
}

function buildImageBlockEl(block) {
    var fig = document.createElement("figure");
    fig.className = "plexiscribe-image-block";
    var img = document.createElement("img");
    var safe = sanitizeImageUrl(block.src);
    img.src = safe || "";
    img.alt = imageBlockAlt(block);
    img.setAttribute("data-image-src", block.src ? String(block.src).slice(0, 2000) : "");
    fig.appendChild(img);
    if (block.caption) {
        var cap = document.createElement("figcaption");
        cap.contentEditable = "true";
        cap.textContent = String(block.caption).slice(0, 2000);
        fig.appendChild(cap);
    }
    return fig;
}

function buildTableBlockEl(block) {
    var table = document.createElement("table");
    table.className = "plexiscribe-table-block";
    table.setAttribute("aria-label", "Document table");
    var rows = Array.isArray(block.rows) ? block.rows.slice(0, 200) : [];
    rows.forEach(function (row, rowIndex) {
        var tr = document.createElement("tr");
        (Array.isArray(row) ? row.slice(0, 50) : []).forEach(function (cell) {
            // The first row is authored as the header row by the insert-table
            // dialog; keep that contract when the block is rendered again.
            var cellEl = document.createElement(rowIndex === 0 ? "th" : "td");
            if (rowIndex === 0) cellEl.setAttribute("scope", "col");
            cellEl.contentEditable = "true";
            cellEl.textContent = String(cell == null ? "" : cell).slice(0, 5000);
            tr.appendChild(cellEl);
        });
        table.appendChild(tr);
    });
    return table;
}

function createBlockElement(block, index) {
    var tag = blockTag(block.type);
    var el;
    if (tag === "hr") {
        el = document.createElement("hr");
    } else if (block.type === "image") {
        el = buildImageBlockEl(block);
    } else if (block.type === "table") {
        el = buildTableBlockEl(block);
    } else {
        el = document.createElement(tag);
    }
    el.setAttribute("data-block-index", String(index));
    el.setAttribute("data-block-type", block.type);
    el.setAttribute("data-block-id", blockIdFor(block));
    el.spellcheck = true;
    if (block.type !== "image" && block.type !== "table") {
        el.contentEditable = "true";
    }
    if (block.styles) {
        if (block.styles.fontFamily) el.style.fontFamily = block.styles.fontFamily;
        if (block.styles.fontSize) el.style.fontSize = block.styles.fontSize + "pt";
        if (block.styles.fontWeight) el.style.fontWeight = String(block.styles.fontWeight);
        if (block.styles.lineHeight) el.style.lineHeight = String(block.styles.lineHeight);
        if (block.styles.alignment) el.style.textAlign = block.styles.alignment;
        if (block.styles.color) el.style.color = block.styles.color;
        if (block.styles.textAlign) el.style.textAlign = block.styles.textAlign;
    }
    if (block.type === "checklist_item") {
        el.innerHTML = renderBlockInnerHtml(block);
        if (block.checked) {
            el.style.textDecoration = "line-through";
            el.style.opacity = "0.6";
        }
    } else if (block.type !== "image" && block.type !== "table") {
        el.innerHTML = renderBlockInnerHtml(block);
    }
    return el;
}

// === Inline mark rendering (marks -> HTML) ===

const MARK_WRAP_ORDER = ["link", "bold", "italic", "underline", "strike", "superscript", "subscript", "suggestion", "color", "highlight", "font", "size", "note"];

function escapeHtmlText(text) {
    return String(text == null ? "" : text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function escapeHtmlAttr(text) {
    return escapeHtmlText(text).replace(/'/g, "&#39;");
}

function safeCss(value) {
    var v = String(value == null ? "" : value).replace(/[<>;&"']/g, "").trim();
    // Defense-in-depth: a style attribute is built by string concatenation, so
    // reject anything that could smuggle a scriptable URL, a legacy CSS
    // expression, or an escape sequence through the remaining characters.
    if (/url\s*\(|expression\s*\(|javascript\s*:|vbscript\s*:|@import|-moz-binding|\\/i.test(v)) {
        return "";
    }
    return v;
}

function sanitizeLinkHref(value) {
    var v = stripUrlControlChars(String(value == null ? "" : value).trim());
    if (!v) return "#";
    // Reject scriptable/data/file schemes and any non-http(s)/mailto scheme so
    // a crafted document cannot render a clickable ``javascript:`` URL (stored
    // XSS). Scheme-less paths (relative URLs, ``#`` anchors) are allowed.
    // Control characters (TAB/LF/CR) are stripped first: the browser URL
    // parser drops them before resolving the href, so `java\nscript:` would
    // otherwise sail past this regex and become a javascript: link on click.
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^(https?|mailto):/i.test(v)) return "#";
    return v;
}

function sanitizeImageUrl(url) {
    if (typeof url !== "string") return null;
    var trimmed = url.trim();
    // Allow http(s), root-relative, and image data URLs only; reject anything
    // else (javascript:, vbscript:, non-image data:, etc.).
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^\//i.test(trimmed)) return trimmed;
    if (/^data:image\//i.test(trimmed)) return trimmed;
    return null;
}

function marksActiveAt(marks, pos) {
    const active = {};
    for (const m of marks) {
        if (m.value == null || m.value === false) continue;
        if (pos >= m.start && pos < m.end) active[m.key] = m.value;
    }
    return active;
}

function sameMarkSet(a, b) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
        if (a[k] !== b[k]) return false;
    }
    return true;
}

function wrapInMarks(text, markSet) {
    let wrapped = text;
    for (const key of MARK_WRAP_ORDER) {
        const value = markSet[key];
        if (value == null || value === false) continue;
        switch (key) {
            case "bold": wrapped = "<b>" + wrapped + "</b>"; break;
            case "italic": wrapped = "<i>" + wrapped + "</i>"; break;
            case "underline": wrapped = "<u>" + wrapped + "</u>"; break;
            case "strike": wrapped = "<s>" + wrapped + "</s>"; break;
            case "suggestion": wrapped = '<span class="plexiscribe-suggestion">' + wrapped + "</span>"; break;
            case "superscript": wrapped = "<sup>" + wrapped + "</sup>"; break;
            case "subscript": wrapped = "<sub>" + wrapped + "</sub>"; break;
            case "link": wrapped = '<a href="' + escapeHtmlAttr(sanitizeLinkHref(value)) + '" target="_blank" rel="noopener noreferrer">' + wrapped + '<span class="pcx-sr-only"> (opens in a new tab)</span>' + "</a>"; break;
            case "color": wrapped = '<span style="color:' + safeCss(value) + '">' + wrapped + "</span>"; break;
            case "highlight": wrapped = '<span style="background-color:' + safeCss(value) + '">' + wrapped + "</span>"; break;
            case "font": wrapped = '<span style="font-family:' + safeCss(value) + '">' + wrapped + "</span>"; break;
            case "size": wrapped = '<span style="font-size:' + safeCss(value) + '">' + wrapped + "</span>"; break;
            case "note": {
                const noteValue = sanitizeNoteValue(value);
                if (!noteValue) break;
                const noteNumber = noteValue.number != null ? noteValue.number : wrapped;
                wrapped = buildNoteReferenceHtml(noteValue.type, noteValue.id, noteNumber, noteValue.text);
                break;
            }
        }
    }
    return wrapped;
}

function renderBlockInnerHtml(block) {
    const content = block.content == null ? "" : String(block.content);
    const marks = visibleMarks(normalizeMarks(block.marks));
    if (!marks.length) return escapeHtmlText(content);
    let html = "";
    let start = 0;
    const n = content.length;
    while (start < n) {
        let end = start + 1;
        const active = marksActiveAt(marks, start);
        while (end < n) {
            if (!sameMarkSet(marksActiveAt(marks, end), active)) break;
            end++;
        }
        html += wrapInMarks(escapeHtmlText(content.slice(start, end)), active);
        start = end;
    }
    return html;
}

// === Inline mark extraction (DOM -> marks) ===

// getContent() -> extractMarks() walks the block DOM on every editor change and
// reads a fixed set of inline CSS properties from every styled <span>. Each read
// used to compile a brand-new RegExp even though the property name is one of a
// handful of literals. Cache the compiled expression by the literal property so
// the DOM->model walk stops recompiling it. String.prototype.match() with a
// non-global regex never consults lastIndex, so a shared expression is safe to
// reuse. Bounded, and exposed as a factory, so reuse and the cap can be asserted
// deterministically without a DOM (mirrors suite/launcher/highlight.js).
export const DEFAULT_CSS_PROP_REGEX_CACHE_LIMIT = 16;

export function createCssPropRegexCache(limit = DEFAULT_CSS_PROP_REGEX_CACHE_LIMIT) {
    const max = Math.max(1, Math.floor(Number(limit) || DEFAULT_CSS_PROP_REGEX_CACHE_LIMIT));
    const map = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;

    return {
        regexFor(prop) {
            const key = String(prop);
            let expression = map.get(key);
            if (expression !== undefined) {
                hits += 1;
                return expression;
            }
            misses += 1;
            const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            expression = new RegExp("(?:^|;)\\s*" + escaped + "\\s*:\\s*([^;]+)", "i");
            map.set(key, expression);
            while (map.size > max) {
                map.delete(map.keys().next().value);
                evictions += 1;
            }
            return expression;
        },
        clear() {
            map.clear();
            hits = 0;
            misses = 0;
            evictions = 0;
        },
        get size() { return map.size; },
        get stats() { return { hits, misses, evictions, size: map.size, limit: max }; },
    };
}

let sharedCssPropRegexCache = null;
export function getCssPropRegexCache() {
    if (!sharedCssPropRegexCache) sharedCssPropRegexCache = createCssPropRegexCache();
    return sharedCssPropRegexCache;
}

function extractCssProp(style, prop) {
    const re = getCssPropRegexCache().regexFor(prop);
    const m = style.match(re);
    if (!m) return null;
    return m[1].trim();
}

function extractMarks(el) {
    const marks = [];
    let pos = 0;
    function walk(node, inherited) {
        if (node.nodeType === 3) {
            const text = node.textContent || "";
            if (text.length) {
                for (const key of Object.keys(inherited)) {
                    const value = inherited[key];
                    if (value == null || value === false) continue;
                    marks.push({ start: pos, end: pos + text.length, key, value });
                }
                pos += text.length;
            }
            return;
        }
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toLowerCase();
        const childInherited = Object.assign({}, inherited);
        if (tag === "b" || tag === "strong") childInherited.bold = true;
        else if (tag === "i" || tag === "em") childInherited.italic = true;
        else if (tag === "u") childInherited.underline = true;
        else if (tag === "s" || tag === "strike" || tag === "del") childInherited.strike = true;
        else if (tag === "sup") {
            if (node.classList && node.classList.contains("plexiscribe-note-ref")) {
                const noteValue = sanitizeNoteValue({
                    type: node.getAttribute("data-note-type"),
                    id: node.getAttribute("data-note-id"),
                    text: node.getAttribute("data-note-text"),
                    number: node.getAttribute("data-note-number"),
                });
                if (noteValue) childInherited.note = noteValue;
            } else {
                childInherited.superscript = true;
            }
        }
        else if (tag === "sub") childInherited.subscript = true;
        else if (tag === "a") childInherited.link = node.getAttribute("href") || "";
        else if (tag === "span") {
            if (node.classList && node.classList.contains("plexiscribe-suggestion")) {
                childInherited.suggestion = true;
            }
            const style = node.getAttribute("style") || "";
            if (style) {
                const color = extractCssProp(style, "color");
                if (color) childInherited.color = color;
                const bg = extractCssProp(style, "background-color");
                if (bg) childInherited.highlight = bg;
                const ff = extractCssProp(style, "font-family");
                if (ff) childInherited.font = ff;
                const fs = extractCssProp(style, "font-size");
                if (fs) childInherited.size = fs;
            }
        }
        for (const child of node.childNodes) walk(child, childInherited);
    }
    for (const child of el.childNodes) walk(child, {});
    return normalizeMarks(marks);
}

function createEditor(container, options) {
    options = options || {};
    var editorEl = document.createElement("div");
    editorEl.className = "plexiscribe-editor";
    editorEl.contentEditable = !options.readOnly;
    editorEl.spellcheck = true;
    editorEl.setAttribute("role", "document");
    editorEl.setAttribute("aria-label", "Document editor");
    container.appendChild(editorEl);

    var blocks = options.blocks || DEFAULT_BLOCKS;
    blocks.forEach(function (block, index) {
        var el = createBlockElement(block, index);
        editorEl.appendChild(el);
        if (index < blocks.length - 1) {
            editorEl.appendChild(document.createElement("br"));
        }
    });

    if (editorEl.childNodes.length === 0) {
        var defaultBlock = createBlockElement(DEFAULT_BLOCKS[0], 0);
        editorEl.appendChild(defaultBlock);
    }

    // Native contenteditable paste inserts clipboard HTML verbatim. A crafted
    // clipboard payload can carry <script>, event handlers and javascript:/
    // data: URLs, which would become live markup in the app origin; only the
    // export and remote/collab render paths were sanitized. Intercept the HTML
    // flavour, run it through the same fail-closed scrubber, and insert only
    // the sanitized fragment. Plain-text pastes (no text/html flavour) are
    // left to the browser unchanged.
    editorEl.addEventListener("paste", function (e) {
        var cd = e.clipboardData || (typeof window !== "undefined" && window.clipboardData);
        if (!cd || typeof cd.getData !== "function") return;
        var html;
        try { html = cd.getData("text/html"); } catch { return; }
        if (!html) return; // no HTML flavour -> leave native plain-text paste alone
        // Intercept every rich paste up front: once we take responsibility for
        // it, the raw clipboard HTML must never fall through to the browser's
        // native contenteditable paste (which would reintroduce active markup).
        e.preventDefault();
        var safeHtml = sanitizeExportedHtml(html);

        // A rich paste can carry a `text/html` flavour composed entirely of
        // active markup (e.g. a <script>/<iframe> copied from a devtools view).
        // Sanitizing that leaves an empty string; returning here used to drop
        // the whole paste, including the real `text/plain` content the user
        // copied. Fall back to that plain text so nothing is silently lost.
        // It is inserted as inert text nodes, so no clipboard markup becomes
        // live in the editor, and a toast explains why formatting is gone.
        if (!safeHtml) {
            var plain;
            try { plain = cd.getData("text/plain") || ""; } catch { plain = ""; }
            if (!plain) return; // nothing sanitizable and no plain text: insert nothing
            var sel0 = typeof window.getSelection === "function" ? window.getSelection() : null;
            var range0 = null;
            if (sel0 && sel0.rangeCount > 0) {
                try { range0 = sel0.getRangeAt(0); } catch { range0 = null; }
            }
            var textFrag = document.createDocumentFragment();
            var lines = String(plain).split(/\r\n|\r|\n/);
            var lastLine = null;
            lines.forEach(function (line, idx) {
                if (idx > 0) textFrag.appendChild(document.createElement("br"));
                lastLine = document.createTextNode(line);
                textFrag.appendChild(lastLine);
            });
            if (range0) {
                range0.deleteContents();
                range0.insertNode(textFrag);
                if (lastLine) {
                    range0.setStartAfter(lastLine);
                    range0.collapse(true);
                    if (sel0) { sel0.removeAllRanges(); sel0.addRange(range0); }
                }
            } else {
                editorEl.appendChild(textFrag);
            }
            if (typeof window.showToast === "function") {
                window.showToast("Pasted content could not be formatted; only plain text was inserted.", "info");
            }
            return;
        }

        var sel = typeof window.getSelection === "function" ? window.getSelection() : null;
        var range = null;
        if (sel && sel.rangeCount > 0) {
            try { range = sel.getRangeAt(0); } catch { range = null; }
        }
        var frag;
        try {
            frag = range && typeof range.createContextualFragment === "function"
                ? range.createContextualFragment(safeHtml)
                : document.createRange().createContextualFragment(safeHtml);
        } catch {
            // Range.createContextualFragment is missing in some engines. Fall
            // back to a detached div; safeHtml is already sanitized, so this
            // cannot activate markup.
            var tmp = document.createElement("div");
            tmp.innerHTML = safeHtml;
            frag = document.createDocumentFragment();
            while (tmp.firstChild) frag.appendChild(tmp.firstChild);
        }
        if (!frag) return;
        if (range) {
            range.deleteContents();
            var last = frag.lastChild;
            range.insertNode(frag);
            if (last) {
                range.setStartAfter(last);
                range.collapse(true);
                if (sel) { sel.removeAllRanges(); sel.addRange(range); }
            }
        } else {
            editorEl.appendChild(frag);
        }
    });

    if (options.onChange) {
        // getContent() walks the block DOM; coalesce input events so a burst of
        // keystrokes produces one change notification.
        var changeTimer = null;
        var flushChange = function () {
            if (changeTimer) {
                clearTimeout(changeTimer);
                changeTimer = null;
            }
            options.onChange(getContent());
        };
        editorEl.addEventListener("input", function () {
            if (changeTimer) clearTimeout(changeTimer);
            changeTimer = setTimeout(flushChange, 60);
        });
    }

    var editor = {
        element: editorEl,
        state: { doc: { blocks: blocks } },
    };
    // Bind the module-level getContent/setContent (which rely on ``this``) to
    // this editor instance so callers can read/write the live document without
    // re-implementing the DOM walk.
    editor.getContent = function () { return getContent.call(this); };
    editor.setContent = function (doc) { return setContent.call(this, doc); };
    return editor;
}

function getContent() {
    if (!this || !this.element) return { blocks: [] };
    var editorEl = this.element;
    var nodes = editorEl.childNodes;
    var blocks = [];
    for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (node.nodeType === 3) {
            if (node.textContent.trim()) {
                blocks.push({
                    id: nextBlockId(),
                    type: "paragraph",
                    content: node.textContent,
                    styles: {},
                });
            }
        } else if (node.nodeType === 1) {
            var tag = node.tagName.toLowerCase();
            // ``<br>`` nodes are visual separators inserted between blocks;
            // they are not document blocks and must be skipped so the content
            // model round-trips exactly.
            if (tag === "br") continue;
            var blockType = mapTagToBlockType(tag);
            var childText = node.textContent || "";
            var styles = extractStyles(node);
            var block = {
                id: node.getAttribute("data-block-id") || nextBlockId(),
                type: blockType,
                content: childText,
                styles: styles,
            };
            if (blockType === "image") {
                var imgEl = node.querySelector("img");
                block.src = imgEl ? (imgEl.getAttribute("data-image-src") || imgEl.getAttribute("src") || "") : "";
                var capEl = node.querySelector("figcaption");
                block.caption = capEl ? capEl.textContent : "";
            } else if (blockType === "table") {
                block.rows = [];
                node.querySelectorAll("tr").forEach(function (tr) {
                    var row = [];
                    tr.querySelectorAll("td,th").forEach(function (td) {
                        row.push(td.textContent || "");
                    });
                    block.rows.push(row);
                });
            } else {
                block.marks = extractMarks(node);
            }
            blocks.push(block);
        }
    }
    return { blocks: blocks };
}

function mapTagToBlockType(tag) {
    switch (tag) {
        case "h1": return "heading1";
        case "h2": return "heading2";
        case "h3": return "heading3";
        case "h4": return "heading4";
        case "h5": return "heading5";
        case "h6": return "heading6";
        case "blockquote": return "blockquote";
        case "pre": return "code_block";
        case "li": return "list_item";
        case "hr": return "horizontal_rule";
        case "table": return "table";
        case "figure": return "image";
        case "img": return "image";
        default: return "paragraph";
    }
}

function extractStyles(el) {
    var computed = window.getComputedStyle(el);
    return {
        fontFamily: computed.fontFamily || null,
        fontSize: parseFloat(computed.fontSize) || null,
        fontWeight: computed.fontWeight || null,
        lineHeight: parseFloat(computed.lineHeight) || null,
        textAlign: computed.textAlign || null,
        color: computed.color || null,
        fontStyle: computed.fontStyle || null,
        textDecoration: computed.textDecoration || null,
    };
}

function setContent(doc) {
    if (!this || !this.element) return;
    var editorEl = this.element;
    editorEl.innerHTML = "";
    if (!doc || !doc.blocks || !doc.blocks.length) return;

    doc.blocks.forEach(function (block, index) {
        var el = createBlockElement(block, index);
        editorEl.appendChild(el);
        if (index < doc.blocks.length - 1) {
            editorEl.appendChild(document.createElement("br"));
        }
    });
}

function insertBlock(type, index) {
    if (!this || !this.element) return;
    var editorEl = this.element;
    var newBlock = {
        type: type || "paragraph",
        content: "",
        styles: { fontSize: 12, fontWeight: 400, lineHeight: 1.6, alignment: "left", fontFamily: "Inter" },
    };
    var el = createBlockElement(newBlock, index || 0);
    var children = editorEl.childNodes;
    if (children.length === 0) {
        editorEl.appendChild(el);
    } else if (index === undefined || index >= children.length) {
        editorEl.appendChild(el);
    } else {
        var refNode = children[index] || children[0];
        editorEl.insertBefore(el, refNode);
    }
    el.focus();
}

function deleteBlock(index) {
    if (!this || !this.element) return;
    var editorEl = this.element;
    var children = editorEl.childNodes;
    if (index < 0 || index >= children.length) return;
    editorEl.removeChild(children[index]);
}

function updateBlockContent(index, content) {
    if (!this || !this.element) return;
    var editorEl = this.element;
    var children = editorEl.childNodes;
    if (index < 0 || index >= children.length) return;
    var node = children[index];
    if (node.nodeType === 3) {
        node.textContent = content;
    } else if (node.nodeType === 1) {
        node.textContent = content;
    }
}

function getBlockAtPosition(pos) {
    if (!this || !this.element) return null;
    var editorEl = this.element;
    var children = editorEl.childNodes;
    var accumulated = 0;
    for (var i = 0; i < children.length; i++) {
        var node = children[i];
        var textLen = node.textContent ? node.textContent.length : 0;
        if (pos >= accumulated && pos <= accumulated + textLen) {
            return { index: i, block: node, textOffset: pos - accumulated };
        }
        accumulated += textLen;
        if (node.nodeName === "BR") accumulated += 1;
    }
    return { index: children.length - 1, block: children[children.length - 1] || null, textOffset: 0 };
}

export {
    createEditor,
    getContent,
    setContent,
    insertBlock,
    deleteBlock,
    updateBlockContent,
    getBlockAtPosition,
    sanitizeLinkHref,
    sanitizeImageUrl,
    BLOCK_TYPES,
    DEFAULT_BLOCKS,
};