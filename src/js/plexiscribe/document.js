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
        xmlParts.push('<' + tag + attrs + '>');
        xmlParts.push(escapeXml(block.content || ""));
        xmlParts.push('</' + tag + '>');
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

        var doc = data.document || data.doc || { blocks: [] };
        var styles = data.styles || data.stylesConfig || {};

        if (data.document && data.document.content_xml) {
            doc = parseContentXml(data.document.content_xml);
        }

        return { doc: doc, styles: styles };
    } catch {
        return { doc: { blocks: [] }, styles: {} };
    }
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
        blocks.push({
            id: blockId,
            type: blockType,
            content: child.textContent || "",
            styles: styles,
            marks: marks,
        });
    }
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