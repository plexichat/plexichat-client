import { escapeHtml } from '../ui/sanitize.js';

// Editor block content is attacker-influenced (collaboration frames / pasted
// rich text) and is serialized into a standalone HTML document below. Escape
// with the statically imported helper, never the mutable `window.escapeHtml`
// bridge: a page script (or DOM clobbering of a named element) can replace that
// bridge with an identity function and turn any block into live markup in the
// exported file.
export function exportToHtml(doc) {
    if (!doc || !doc.blocks || !doc.blocks.length) return "<p></p>";

    var html = ['<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Document</title>'];
    html.push('<style>body{font-family:Inter,sans-serif;font-size:12pt;line-height:1.6;color:#333;max-width:800px;margin:0 auto;padding:20px;}');
    html.push('h1{font-size:32pt;font-weight:700;margin-top:1.5em;margin-bottom:0.5em;}');
    html.push('h2{font-size:22pt;font-weight:600;margin-top:1.2em;margin-bottom:0.4em;}');
    html.push('h3{font-size:18pt;font-weight:600;margin-top:1em;margin-bottom:0.3em;}');
    html.push('h4{font-size:15pt;font-weight:500;margin-top:0.8em;margin-bottom:0.2em;}');
    html.push('blockquote{border-left:4px solid #6366f1;padding-left:16px;color:#666;font-style:italic;}');
    html.push('pre{background:#0f172a;color:#e6e6e6;padding:12px;border-radius:4px;overflow-x:auto;font-family:monospace;font-size:10pt;}');
    html.push('ul,ol{padding-left:20px;}');
    html.push('table{border-collapse:collapse;width:100%;}');
    html.push('th,td{border:1px solid #ddd;padding:8px;text-align:left;}');
    html.push('th{background:#f3f4f6;font-weight:600;}');
    html.push('hr{border:none;border-top:1px solid #ddd;margin:1.5em 0;}');
    html.push('</style></head><body><main>');

    doc.blocks.forEach(function (block) {
        var type = block.type || "paragraph";
        var content = escapeHtml(block.content || "");
        var styles = block.styles || {};

        switch (type) {
            case "heading1": html.push('<h1>' + content + '</h1>'); break;
            case "heading2": html.push('<h2>' + content + '</h2>'); break;
            case "heading3": html.push('<h3>' + content + '</h3>'); break;
            case "heading4": html.push('<h4>' + content + '</h4>'); break;
            case "heading5": html.push('<h5>' + content + '</h5>'); break;
            case "heading6": html.push('<h6>' + content + '</h6>'); break;
            case "blockquote": html.push('<blockquote>' + content + '</blockquote>'); break;
            case "code_block": html.push('<pre>' + escapeHtml(content) + '</pre>'); break;
            case "list_item": html.push('<li>' + content + '</li>'); break;
            case "checklist_item": html.push('<li>' + content + '</li>'); break;
            case "image": html.push('<img src="' + escapeAttr(content) + '" alt="' + escapeAttr(styles.alt || "") + '"/>'); break;
            case "table": html.push(content); break;
            case "horizontal_rule": html.push('<hr/>'); break;
            default: html.push('<p>' + content + '</p>'); break;
        }
    });

    html.push('</main></body></html>');
    return html.join("");
}

function escapeAttr(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export function exportToMarkdown(doc) {
    if (!doc || !doc.blocks || !doc.blocks.length) return "";

    var mdParts = [];

    doc.blocks.forEach(function (block) {
        var type = block.type || "paragraph";
        var content = block.content || "";

        switch (type) {
            case "heading1": mdParts.push("# " + content); break;
            case "heading2": mdParts.push("## " + content); break;
            case "heading3": mdParts.push("### " + content); break;
            case "heading4": mdParts.push("#### " + content); break;
            case "heading5": mdParts.push("##### " + content); break;
            case "heading6": mdParts.push("###### " + content); break;
            case "blockquote": mdParts.push("> " + content); break;
            case "code_block": mdParts.push("```\n" + content + "\n```"); break;
            case "list_item": mdParts.push("- " + content); break;
            case "checklist_item": mdParts.push("- [ ] " + content); break;
            case "image": mdParts.push("![" + (block.styles && block.styles.alt ? block.styles.alt : "") + "](" + content + ")"); break;
            case "horizontal_rule": mdParts.push("---"); break;
            default: mdParts.push(content); break;
        }
        mdParts.push("");
    });

    return mdParts.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function exportToText(doc) {
    if (!doc || !doc.blocks || !doc.blocks.length) return "";

    var textParts = [];
    doc.blocks.forEach(function (block) {
        var type = block.type || "paragraph";
        var content = block.content || "";

        switch (type) {
            case "heading1":
            case "heading2":
            case "heading3":
            case "heading4":
            case "heading5":
            case "heading6":
                textParts.push(content.toUpperCase());
                textParts.push("");
                break;
            case "blockquote":
                textParts.push("> " + content);
                textParts.push("");
                break;
            case "code_block":
                textParts.push("```");
                textParts.push(content);
                textParts.push("```");
                textParts.push("");
                break;
            case "horizontal_rule":
                textParts.push("---");
                textParts.push("");
                break;
            case "image":
                textParts.push("[Image: " + content + "]");
                textParts.push("");
                break;
            default:
                textParts.push(content);
                textParts.push("");
                break;
        }
    });

    return textParts.join("\n").replace(/\n{2,}/g, "\n\n").trim() + "\n";
}

export function downloadBlob(content, filename, mimeType) {
    var blob = new Blob([content], { type: mimeType || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename || "download";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}