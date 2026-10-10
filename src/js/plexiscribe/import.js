export function importFromMarkdown(mdText) {
    if (!mdText || typeof mdText !== "string") return { blocks: [] };

    var blocks = [];
    var lines = mdText.split(/\n/);
    var currentBlock = null;
    var listType = null;

    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var trimmed = line.trim();

        if (trimmed === "") {
            if (currentBlock) {
                blocks.push(currentBlock);
                currentBlock = null;
            }
            listType = null;
            continue;
        }

        var headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
        if (headingMatch) {
            if (currentBlock) {
                blocks.push(currentBlock);
            }
            var level = headingMatch[1].length;
            currentBlock = {
                type: "heading" + level,
                content: headingMatch[2].trim(),
                styles: {},
            };
            listType = null;
            continue;
        }

        var codeMatch = trimmed.match(/^```(.+)?$/);
        if (codeMatch && !codeMatch[1]) {
            if (currentBlock) {
                blocks.push(currentBlock);
                currentBlock = null;
            }
            listType = null;
            var codeContent = [];
            i++;
            while (i < lines.length && !lines[i].trim().startsWith("```")) {
                codeContent.push(lines[i]);
                i++;
            }
            blocks.push({
                type: "code_block",
                content: codeContent.join("\n"),
                styles: {},
            });
            continue;
        }

        var hrMatch = trimmed.match(/^(-{3,}|={3,}|\*{3,}|_{3,})$/);
        if (hrMatch) {
            if (currentBlock) {
                blocks.push(currentBlock);
            }
            currentBlock = {
                type: "horizontal_rule",
                content: "",
                styles: {},
            };
            blocks.push(currentBlock);
            currentBlock = null;
            listType = null;
            continue;
        }

        var quoteMatch = trimmed.match(/^>\s?(.*)$/);
        if (quoteMatch) {
            if (currentBlock && currentBlock.type !== "blockquote") {
                blocks.push(currentBlock);
            }
            var quoteText = quoteMatch[1] || "";
            if (currentBlock && currentBlock.type === "blockquote") {
                currentBlock.content += "\n" + quoteText;
            } else {
                currentBlock = {
                    type: "blockquote",
                    content: quoteText,
                    styles: {},
                };
            }
            listType = null;
            continue;
        }

        var listMatch = trimmed.match(/^(\s*[-*+]|\s*\d+\.)\s+(.+)$/);
        if (listMatch) {
            var isOrdered = /^\s*\d+\./.test(trimmed);
            if (currentBlock && currentBlock.type === "list_item" && listType === (isOrdered ? "ordered" : "unordered")) {
                blocks.push(currentBlock);
            } else if (currentBlock && currentBlock.type !== "list_item") {
                if (currentBlock) blocks.push(currentBlock);
            }
            currentBlock = {
                type: "list_item",
                content: listMatch[2].trim(),
                styles: { listStyle: isOrdered ? "decimal" : "disc" },
            };
            listType = isOrdered ? "ordered" : "unordered";
            continue;
        }

        if (currentBlock && currentBlock.type === "paragraph") {
            currentBlock.content += "\n" + trimmed;
        } else {
            if (currentBlock) blocks.push(currentBlock);
            currentBlock = {
                type: "paragraph",
                content: trimmed,
                styles: {},
            };
            listType = null;
        }
    }

    if (currentBlock) {
        blocks.push(currentBlock);
    }

    return { blocks: blocks };
}

export function importFromHTML(htmlString) {
    if (!htmlString || typeof htmlString !== "string") return { blocks: [] };

    var blocks = [];
    var parser = new DOMParser();
    var doc = parser.parseFromString(htmlString, "text/html");
    var body = doc.body;

    if (!body) return { blocks: [] };

    // Leaf block tags emit exactly one block and are NOT recursed into; only
    // unknown/container elements recurse, so a `<p>` no longer duplicates its
    // text via the child text-node walk.
    function processNode(node) {
        if (node.nodeType === 3) {
            var text = node.textContent.trim();
            if (text && blocks.length > 0 && blocks[blocks.length - 1].type === "paragraph") {
                blocks[blocks.length - 1].content += " " + text;
            } else if (text) {
                blocks.push({ type: "paragraph", content: text, styles: {} });
            }
            return;
        }
        if (node.nodeType !== 1) return;

        var tag = node.tagName.toLowerCase();
        switch (tag) {
            case "h1":
                blocks.push({ type: "heading1", content: node.textContent.trim(), styles: {} });
                return;
            case "h2":
                blocks.push({ type: "heading2", content: node.textContent.trim(), styles: {} });
                return;
            case "h3":
                blocks.push({ type: "heading3", content: node.textContent.trim(), styles: {} });
                return;
            case "h4":
                blocks.push({ type: "heading4", content: node.textContent.trim(), styles: {} });
                return;
            case "h5":
                blocks.push({ type: "heading5", content: node.textContent.trim(), styles: {} });
                return;
            case "h6":
                blocks.push({ type: "heading6", content: node.textContent.trim(), styles: {} });
                return;
            case "p":
                blocks.push({ type: "paragraph", content: node.textContent.trim(), styles: {} });
                return;
            case "blockquote":
                blocks.push({ type: "blockquote", content: node.textContent.trim(), styles: {} });
                return;
            case "pre":
                blocks.push({ type: "code_block", content: node.textContent.trim(), styles: {} });
                return;
            case "ul":
            case "ol":
                node.querySelectorAll("li").forEach(function (li) {
                    blocks.push({
                        type: "list_item",
                        content: li.textContent.trim(),
                        styles: { listStyle: tag === "ol" ? "decimal" : "disc" },
                    });
                });
                return;
            case "li":
                blocks.push({ type: "list_item", content: node.textContent.trim(), styles: {} });
                return;
            case "table":
                blocks.push({ type: "table", content: node.outerHTML.trim(), styles: {} });
                return;
            case "hr":
                blocks.push({ type: "horizontal_rule", content: "", styles: {} });
                return;
            case "img":
                blocks.push({
                    type: "image",
                    content: node.getAttribute("src") || "",
                    styles: { alt: node.getAttribute("alt") || "", src: node.getAttribute("src") || "" },
                });
                return;
            case "a":
                var linkText = node.textContent.trim();
                var href = node.getAttribute("href") || "";
                blocks.push({ type: "paragraph", content: linkText + " (" + href + ")", styles: {} });
                return;
            default:
                // Unknown/container element: recurse to find known blocks.
                break;
        }

        for (var i = 0; i < node.childNodes.length; i++) {
            processNode(node.childNodes[i]);
        }
    }

    Array.from(body.childNodes).forEach(function (child) {
        processNode(child);
    });

    if (blocks.length === 0 && body.textContent && body.textContent.trim()) {
        blocks.push({ type: "paragraph", content: body.textContent.trim(), styles: {} });
    }

    return { blocks: blocks };
}

export function importFromPlainText(text) {
    if (!text || typeof text !== "string") return { blocks: [] };

    var blocks = [];
    var paragraphs = text.split(/\n\n+/);

    paragraphs.forEach(function (para) {
        var trimmed = para.trim();
        if (!trimmed) return;

        if (trimmed.startsWith("```") && trimmed.endsWith("```")) {
            blocks.push({ type: "code_block", content: trimmed.slice(3, -3).trim(), styles: {} });
        } else if (/^-{3,}|={3,}|\*{3,}|_{3,}$/.test(trimmed)) {
            blocks.push({ type: "horizontal_rule", content: "", styles: {} });
        } else if (trimmed.startsWith(">")) {
            blocks.push({ type: "blockquote", content: trimmed.replace(/^>\s*/, ""), styles: {} });
        } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || trimmed.startsWith("+ ")) {
            blocks.push({ type: "list_item", content: trimmed.slice(2).trim(), styles: { listStyle: "disc" } });
        } else if (/^\d+\.\s/.test(trimmed)) {
            blocks.push({ type: "list_item", content: trimmed.replace(/^\d+\.\s*/, "").trim(), styles: { listStyle: "decimal" } });
        } else {
            blocks.push({ type: "paragraph", content: trimmed, styles: {} });
        }
    });

    return { blocks: blocks };
}