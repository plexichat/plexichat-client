const BLOCK_TYPES = [
    "paragraph", "heading1", "heading2", "heading3", "heading4", "heading5", "heading6",
    "blockquote", "code_block", "list_item", "checklist_item", "image", "table", "horizontal_rule",
];

const DEFAULT_BLOCKS = [
    { type: "heading1", content: "Untitled Document", styles: { fontSize: 32, fontWeight: 700, lineHeight: 1.2, alignment: "left", fontFamily: "Playfair Display" } },
    { type: "paragraph", content: "Start writing...", styles: { fontSize: 12, fontWeight: 400, lineHeight: 1.6, alignment: "left", fontFamily: "Inter" } },
];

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
        default: return "p";
    }
}

function createBlockElement(block, index) {
    var tag = blockTag(block.type);
    var el;
    if (tag === "hr") {
        el = document.createElement("hr");
    } else {
        el = document.createElement(tag);
    }
    el.setAttribute("data-block-index", String(index));
    el.setAttribute("data-block-type", block.type);
    el.contentEditable = "true";
    el.spellcheck = true;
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
        el.textContent = (block.content || "");
        if (block.checked) {
            el.style.textDecoration = "line-through";
            el.style.opacity = "0.6";
        }
    } else {
        el.textContent = (block.content || "");
    }
    return el;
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

    if (options.onChange) {
        editorEl.addEventListener("input", function () {
            options.onChange(getContent());
        });
    }

    return {
        element: editorEl,
        state: { doc: { blocks: blocks } },
    };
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
                    type: "paragraph",
                    content: node.textContent,
                    styles: {},
                });
            }
        } else if (node.nodeType === 1) {
            var tag = node.tagName.toLowerCase();
            var blockType = mapTagToBlockType(tag);
            var childText = node.textContent || "";
            var styles = extractStyles(node);
            blocks.push({
                type: blockType,
                content: childText,
                styles: styles,
            });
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
    BLOCK_TYPES,
    DEFAULT_BLOCKS,
};