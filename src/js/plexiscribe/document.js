import { importFromHTML } from './import.js';
import { sanitizeNoteValue } from './notes.js';
import { stripUrlControlChars } from './url-href.js';

// Imported documents and remote snapshots are untrusted. Cap the amount of
// data we materialize so a crafted artifact cannot freeze the editor with an
// unbounded number of blocks (or inline marks on a single block).
export const MAX_IMPORT_BLOCKS = 20000;
export const MAX_MARKS_PER_BLOCK = 4000;

export function serializeToContentXml(doc) {
    var blocks = (doc && doc.blocks) || [];
    var xmlParts = ['<?xml version="1.0" encoding="UTF-8"?>', '<document>'];
    blocks.forEach(function (block) {
        var tag = blockTypeToXmlTag(block.type);
        // Persist the stable block id so every collaborator loads the same
        // block identity (required for block-level OT to converge), plus the
        // block-level styles and inline marks so formatting survives a save /
        // reload round-trip (previously it was silently dropped).
        var attrs = block.id ? ' id="' + escapeXml(String(block.id)) + '"' : "";
        var styles = cleanStyles(block.styles);
        if (Object.keys(styles).length) {
            attrs += ' styles="' + escapeXml(JSON.stringify(styles)) + '"';
        }
        var marks = serializeMarks(block.marks);
        if (marks.length) {
            attrs += ' marks="' + escapeXml(JSON.stringify(marks)) + '"';
        }
        if (block.type === "image") {
            // Durable image blocks: persist src/caption so they survive a save
            // / reload round-trip (previously only the text content was kept).
            if (block.src) attrs += ' src="' + escapeXml(String(block.src)) + '"';
            if (block.alt) attrs += ' alt="' + escapeXml(String(block.alt)) + '"';
            if (block.caption) attrs += ' caption="' + escapeXml(String(block.caption)) + '"';
            xmlParts.push('<' + tag + attrs + '/>');
        } else if (block.type === "table") {
            // Durable table blocks: persist the grid as a JSON attribute.
            if (block.rows && block.rows.length) {
                attrs += ' rows="' + escapeXml(JSON.stringify(block.rows)) + '"';
            }
            xmlParts.push('<' + tag + attrs + '/>');
        } else {
            xmlParts.push('<' + tag + attrs + '>');
            xmlParts.push(escapeXml(block.content || ""));
            xmlParts.push('</' + tag + '>');
        }
    });
    xmlParts.push('</document>');
    return xmlParts.join("");
}

function cleanStyles(styles) {
    var out = {};
    for (var key of Object.keys(styles || {})) {
        var value = styles[key];
        if (value == null || value === "") continue;
        out[key] = value;
    }
    return out;
}

// Block-level style keys the renderer actually consumes. Anything else in an
// imported document is dropped so a crafted file cannot smuggle a key that a
// future renderer might interpret as a raw style/attribute assignment.
var SAFE_BLOCK_STYLE_KEYS = [
    "fontFamily", "fontSize", "fontWeight", "lineHeight",
    "alignment", "color", "textAlign",
];

// Inline mark keys the renderer wraps. Unknown keys are dropped so a hostile
// document cannot introduce a mark whose key collides with a future feature.
var SAFE_MARK_KEYS = [
    "link", "bold", "italic", "underline", "strike",
    "superscript", "subscript", "suggestion", "color", "highlight", "font", "size", "note",
];

export function sanitizeCssValue(value) {
    var v = String(value == null ? "" : value).replace(/[<>;&"']/g, "").trim();
    if (/url\s*\(|expression\s*\(|javascript\s*:|vbscript\s*:|@import|-moz-binding|\\/i.test(v)) {
        return "";
    }
    return v;
}

function sanitizeLinkHref(value) {
    var v = stripUrlControlChars(String(value == null ? "" : value).trim());
    if (!v) return "";
    // Control characters are gone: the browser URL parser strips TAB/LF/CR
    // before resolving an href, so validating the stripped string is what
    // prevents `java\nscript:` from becoming a javascript: link on click.
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^(https?|mailto):/i.test(v)) return "";
    return v;
}

export function sanitizeStyles(styles) {
    var out = {};
    if (!styles || typeof styles !== "object") return out;
    SAFE_BLOCK_STYLE_KEYS.forEach(function (key) {
        var value = styles[key];
        if (value == null || value === "") return;
        var cleaned = sanitizeCssValue(value);
        if (cleaned) out[key] = cleaned;
    });
    return out;
}

/**
 * Sanitize a single `property`/`value` pair from a remote `format_text` op.
 *
 * A collaborator op used to be assigned straight to `node.style[property]`,
 * so a crafted op could set `cssText` or `backgroundImage: url(https://…)`,
 * turning another user's document into a tracking beacon / CSS-injection sink
 * (and letting keys such as `__proto__` reach the style object). Remote style
 * assignments must pass the same allowlist and value scrubbing as imported
 * block styles; anything else is refused rather than clamped.
 *
 * @param {*} property CSS property name (camelCase, as used by CSSStyleDeclaration)
 * @param {*} value proposed value
 * @returns {{property: string, value: string}|null} a safe assignment, or null
 */
export function sanitizeStyleAssignment(property, value) {
    if (typeof property !== "string" || SAFE_BLOCK_STYLE_KEYS.indexOf(property) === -1) {
        return null;
    }
    var cleaned = sanitizeCssValue(value);
    return cleaned ? { property: property, value: cleaned } : null;
}

export function sanitizeMarks(marks) {
    var out = [];
    if (!Array.isArray(marks)) return out;
    marks.slice(0, MAX_MARKS_PER_BLOCK).forEach(function (m) {
        if (!m || typeof m !== "object") return;
        if (SAFE_MARK_KEYS.indexOf(m.key) === -1) return;
        var value = m.value;
        if (value == null || value === false) return;
        var start = Number(m.start);
        var end = Number(m.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return;
        if (m.key === "link") {
            value = sanitizeLinkHref(value);
            if (!value) return;
        } else if (m.key === "note") {
            value = sanitizeNoteValue(value);
            if (!value) return;
        } else if (m.key === "color" || m.key === "highlight" || m.key === "font" || m.key === "size") {
            value = sanitizeCssValue(value);
            if (!value) return;
        }
        out.push({ start: start, end: end, key: m.key, value: value });
    });
    return out;
}

export function sanitizeBlocks(blocks) {
    if (!Array.isArray(blocks)) return [];
    return blocks.slice(0, MAX_IMPORT_BLOCKS).map(function (block) {
        if (!block || typeof block !== "object") return { type: "paragraph", content: "", styles: {}, marks: [] };
        var out = {
            id: typeof block.id === "string" ? block.id : undefined,
            type: typeof block.type === "string" ? block.type : "paragraph",
            content: typeof block.content === "string" ? block.content : "",
            styles: sanitizeStyles(block.styles),
            marks: sanitizeMarks(block.marks),
            checked: block.checked === true,
        };
        if (out.type === "image") {
            out.src = sanitizeImageBlockUrl(block.src);
            out.alt = typeof block.alt === "string" ? block.alt.slice(0, 500) : "";
            out.caption = typeof block.caption === "string" ? block.caption.slice(0, 2000) : "";
        } else if (out.type === "table") {
            var rows = Array.isArray(block.rows) ? block.rows.slice(0, 200) : [];
            out.rows = rows.map(function (row) {
                return (Array.isArray(row) ? row.slice(0, 50) : []).map(function (cell) {
                    return String(cell == null ? "" : cell).slice(0, 5000);
                });
            });
        }
        return out;
    });
}

// Inline marks are persisted as visible ranges only: clock/client_id are live
// conflict-resolution metadata and tombstones are explicit clears, neither of
// which belongs in a saved document.
function serializeMarks(marks) {
    var out = [];
    (marks || []).forEach(function (m) {
        if (!m || m.value == null || m.value === false) return;
        out.push({ start: m.start, end: m.end, key: m.key, value: m.value });
    });
    return out;
}

function blockTypeToXmlTag(type) {
    switch (type) {
        case "heading1": return "h1";
        case "heading2": return "h2";
        case "heading3": return "h3";
        case "heading4": return "h4";
        case "heading5": return "h5";
        case "heading6": return "h6";
        case "blockquote": return "blockquote";
        case "code_block": return "code";
        case "list_item": return "list-item";
        case "checklist_item": return "checklist-item";
        case "image": return "image";
        case "table": return "table";
        case "horizontal_rule": return "hr";
        default: return "p";
    }
}

function escapeXml(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

export function serializeToStylesXml(styles) {
    var fonts = (styles && styles.fonts) || [];
    var paragraphStyles = (styles && styles.paragraphStyles) || [];
    var pageSizes = (styles && styles.pageSizes) || [];

    var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<styles>'];

    xml.push('<fonts>');
    fonts.forEach(function (font) {
        xml.push('<font family="' + escapeXml(font.family) + '"');
        if (font.weights) xml.push(' weights="' + escapeXml(font.weights.join(";")) + '"');
        xml.push('/>');
    });
    xml.push('</fonts>');

    xml.push('<paragraph-styles>');
    paragraphStyles.forEach(function (ps) {
        xml.push('<paragraph-style id="' + escapeXml(ps.id) + '" label="' + escapeXml(ps.label) + '">');
        if (ps.properties) {
            xml.push('<properties');
            Object.keys(ps.properties).forEach(function (key) {
                xml.push(' ' + key + '="' + escapeXml(String(ps.properties[key])) + '"');
            });
            xml.push('/>');
        }
        xml.push('</paragraph-style>');
    });
    xml.push('</paragraph-styles>');

    xml.push('<page-sizes>');
    pageSizes.forEach(function (ps) {
        xml.push('<page-size id="' + escapeXml(ps.id) + '"');
        xml.push(' width="' + escapeXml(String(ps.width)) + '"');
        xml.push(' height="' + escapeXml(String(ps.height)) + '"');
        xml.push(' label="' + escapeXml(ps.label) + '"/>');
    });
    xml.push('</page-sizes>');

    xml.push('</styles>');
    return xml.join("");
}

export function serializeToManifestXml() {
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<manifest>\n' +
        '  <version>1</version>\n' +
        '  <format>plexiscribe</format>\n' +
        '  <mimetype>application/vnd.plexichat.plexiscribe</mimetype>\n' +
        '</manifest>';
}

export function serializeToPlexiscribe(doc) {
    var docObj = doc || { blocks: [] };
    var payload = {
        version: 1,
        created_at: docObj.created_at || Date.now(),
        modified_at: Date.now(),
        metadata: {
            author_id: docObj.metadata ? (docObj.metadata.author_id || "unknown") : "unknown",
            author_name: docObj.metadata ? (docObj.metadata.author_name || "Unknown") : "Unknown",
            word_count: docObj.metadata ? (docObj.metadata.word_count || 0) : 0,
            character_count: docObj.metadata ? (docObj.metadata.character_count || 0) : 0,
            page_count: docObj.metadata ? (docObj.metadata.page_count || 1) : 1,
        },
        document: {
            content_xml: serializeToContentXml(docObj),
            content_html: docObj.content_html || "",
        },
        styles: {
            fonts: docObj.styles ? (docObj.styles.fonts || []) : [],
            paragraphStyles: docObj.styles ? (docObj.styles.paragraphStyles || []) : [],
            pageSizes: docObj.styles ? (docObj.styles.pageSizes || []) : [],
        },
        media: docObj.media || [],
    };
    return JSON.stringify(payload);
}

export async function loadFromPlexiscribe(arrayBuffer) {
    try {
        var data;
        if (arrayBuffer instanceof Uint8Array || arrayBuffer instanceof ArrayBuffer) {
            var text = new TextDecoder().decode(arrayBuffer);
            data = JSON.parse(text);
        } else if (typeof arrayBuffer === "string") {
            data = JSON.parse(arrayBuffer);
        } else {
            data = arrayBuffer;
        }

        var styles = data.styles || data.stylesConfig || {};
        var doc = resolveDocumentBlocks(data);

        // Sanitize every imported block so crafted styles/marks JSON cannot
        // reach the renderer with unknown keys or dangerous values.
        doc = { blocks: sanitizeBlocks(doc && doc.blocks) };

        return { doc: doc, styles: styles };
    } catch {
        return { doc: { blocks: [] }, styles: {} };
    }
}

// Normalize every historical plexiscribe payload shape into a block list:
//  * editor shape:  ``document`` is a serialized JSON string containing
//    ``document.content_xml`` (and/or ``content_html``).
//  * nested shape:  ``document.document.{content_xml,content_html,blocks}``
//  * template shape: top-level ``content_html`` (raw HTML from the launcher
//    template gallery) or ``document.content_html``.
//  * classic shape: ``document.blocks``.
// Previously only ``content_xml`` was read, so template-created documents
// (which store raw HTML) opened blank.
function resolveDocumentBlocks(data) {
    var doc = data && data.document;
    if (typeof doc === "string") {
        try {
            doc = JSON.parse(doc).document || doc;
        } catch {
            doc = null;
        }
    }
    if (doc && doc.content_xml) {
        return parseContentXml(doc.content_xml);
    }
    if (doc && doc.content_html) {
        return importFromHTML(doc.content_html);
    }
    if (data && data.content_html) {
        return importFromHTML(data.content_html);
    }
    if (doc && Array.isArray(doc.blocks)) {
        return doc;
    }
    return { blocks: [] };
}

export function parseContentXml(xmlString) {
    var blocks = [];
    if (!xmlString || typeof xmlString !== "string") return { blocks: blocks };

    var tempDiv = document.createElement("div");
    if (typeof DOMParser !== "undefined") {
        try {
            var parser = new DOMParser();
            var xmlDoc = parser.parseFromString(xmlString, "application/xml");
            var parseError = xmlDoc.querySelector("parsererror");
            if (parseError) {
                return { blocks: blocks };
            }
            var root = xmlDoc.documentElement;
            parseXmlBlocks(root, blocks);
        } catch {
            return { blocks: blocks };
        }
    } else {
        tempDiv.innerHTML = xmlString.replace(/<\?xml[^?]*\?>/g, "");
        parseXmlBlocks(tempDiv, blocks);
    }

    return { blocks: blocks };
}

function parseXmlBlocks(container, blocks) {
    var children = container.childNodes;
    for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (child.nodeType === 3) continue;
        if (child.nodeType !== 1) continue;
        var tag = child.tagName.toLowerCase();
        var blockType = xmlTagToBlockType(tag);
        var blockId = child.getAttribute("id") || undefined;
        var styles = {};
        var marks = [];
        var stylesAttr = child.getAttribute("styles");
        if (stylesAttr) {
            try {
                styles = JSON.parse(stylesAttr) || {};
            } catch {
                styles = {};
            }
        }
        var marksAttr = child.getAttribute("marks");
        if (marksAttr) {
            try {
                marks = JSON.parse(marksAttr) || [];
            } catch {
                marks = [];
            }
        }
        var block = {
            id: blockId,
            type: blockType,
            content: child.textContent || "",
            styles: sanitizeStyles(styles),
            marks: sanitizeMarks(marks),
        };
        if (blockType === "image") {
            block.src = sanitizeImageBlockUrl(child.getAttribute("src"));
            block.alt = child.getAttribute("alt") || "";
            block.caption = child.getAttribute("caption") || "";
        } else if (blockType === "table") {
            var rowsAttr = child.getAttribute("rows");
            try {
                block.rows = rowsAttr ? JSON.parse(rowsAttr) : [];
            } catch {
                block.rows = [];
            }
            if (!Array.isArray(block.rows)) block.rows = [];
        }
        blocks.push(block);
    }
}

function sanitizeImageBlockUrl(value) {
    var v = String(value == null ? "" : value).trim();
    if (/^https?:\/\//i.test(v) || /^\//i.test(v) || /^data:image\//i.test(v)) return v;
    return "";
}

function xmlTagToBlockType(tag) {
    switch (tag) {
        case "h1": return "heading1";
        case "h2": return "heading2";
        case "h3": return "heading3";
        case "h4": return "heading4";
        case "h5": return "heading5";
        case "h6": return "heading6";
        case "blockquote": return "blockquote";
        case "code": return "code_block";
        case "list-item": return "list_item";
        case "checklist-item": return "checklist_item";
        case "image": return "image";
        case "table": return "table";
        case "hr": return "horizontal_rule";
        case "p": return "paragraph";
        default: return "paragraph";
    }
}