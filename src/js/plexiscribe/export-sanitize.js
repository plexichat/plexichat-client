/**
 * Sanitize PlexiScribe editor HTML before it is serialized to a print window or
 * an exported .html file.
 *
 * Collaboration renders through the escaped block model, but a local paste can
 * transiently leave script/event-handler markup in the contenteditable. This
 * strips active content (scripts, embeds, event-handler attributes, javascript:
 * URLs) so the editor's own rich formatting is preserved but nothing can
 * execute in the destination document.
 *
 * DOM-free when ``DOMParser`` is unavailable (falls back to the same rules via
 * regex) so it can be unit-tested in Node.
 */

/** @param {string} [html] */
export function sanitizeExportedHtml(html) {
    const raw = String(html == null ? "" : html);

    if (typeof DOMParser === "undefined") {
        return raw
            .replace(/<\s*(script|iframe|object|embed|style|link|meta|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
            .replace(/<\s*(script|iframe|object|embed|style|link|meta|form)\b[^>]*\/?>/gi, "")
            .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
            .replace(/(href|src)\s*=\s*["']?\s*javascript:[^"'>\s]*/gi, "");
    }

    const doc = new DOMParser().parseFromString(raw, "text/html");
    ["script", "iframe", "object", "embed", "style", "link", "meta", "form"].forEach(function (tag) {
        const nodes = doc.querySelectorAll(tag);
        for (let i = 0; i < nodes.length; i++) nodes[i].remove();
    });
    const all = doc.querySelectorAll("*");
    for (let j = 0; j < all.length; j++) {
        const el = all[j];
        const attrs = Array.from(el.attributes);
        for (let k = 0; k < attrs.length; k++) {
            const name = attrs[k].name.toLowerCase();
            const value = attrs[k].value || "";
            if (name.indexOf("on") === 0 || ((name === "href" || name === "src") && /^\s*javascript:/i.test(value))) {
                el.removeAttribute(attrs[k].name);
            }
        }
    }
    return doc.body.innerHTML;
}
