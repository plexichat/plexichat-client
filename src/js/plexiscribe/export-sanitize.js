/**
 * Sanitize PlexiScribe editor HTML before it is serialized to a print window or
 * an exported .html file.
 *
 * Collaboration renders through the escaped block model, but a local paste can
 * transiently leave active markup in the contenteditable. This strips active
 * elements (scripts, embeds, <base>, …), event-handler attributes, `srcdoc`
 * attributes and unsafe URL schemes (javascript:, vbscript:, data:, file: and
 * protocol-relative URLs) so the editor's own rich formatting is preserved but
 * nothing can execute — or hijack a relative link — in the destination
 * document.
 *
 * DOM-free when ``DOMParser`` is unavailable (falls back to the same rules via
 * regex) so it can be unit-tested in Node.
 */

/** Active elements that are never valid in exported document markup. */
const ACTIVE_TAGS = [
    "script", "iframe", "object", "embed", "style", "link", "meta", "form",
    "base", "frame", "frameset", "applet", "template", "foreignobject",
    "animate", "animatetransform", "set", "use",
];

const TAG_ALTERNATION = ACTIVE_TAGS.join("|");
const ACTIVE_TAG_WITH_CONTENT_RE = new RegExp(
    "<\\s*(" + TAG_ALTERNATION + ")\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>", "gi",
);
const ACTIVE_TAG_SELF_CLOSING_RE = new RegExp(
    "<\\s*(" + TAG_ALTERNATION + ")\\b[^>]*\\/?>", "gi",
);

/** Attributes that can make the exported document load or navigate to a URL. */
const URL_ATTRS = new Set([
    "href", "src", "xlink:href", "poster", "action", "formaction",
    "background", "cite", "longdesc", "data",
]);

const URL_ATTR_RE = new RegExp(
    "\\s+(" + [...URL_ATTRS].join("|").replace(/:/g, "\\:") + ")\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)",
    "gi",
);

const NAMED_ENTITIES = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
    tab: "\t", newline: "\n", nbsp: "\u00a0", colon: ":",
};

/** Decode HTML entities repeatedly so obfuscated `jav&#x61;script:` is caught. */
function decodeEntitiesForCheck(value) {
    let text = String(value ?? "");
    for (let pass = 0; pass < 4; pass += 1) {
        const next = text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);?/g, (whole, entity) => {
            if (entity[0] === "#") {
                const code = entity[1] === "x" || entity[1] === "X"
                    ? parseInt(entity.slice(2), 16)
                    : parseInt(entity.slice(1), 10);
                return Number.isFinite(code) && code > 0 && code <= 0x10ffff
                    ? String.fromCodePoint(code)
                    : whole;
            }
            return NAMED_ENTITIES[entity.toLowerCase()] ?? whole;
        });
        if (next === text) break;
        text = next;
    }
    return text;
}

/** Drop whitespace and control characters that browsers ignore inside URLs. */
function stripIgnoredChars(value) {
    let out = "";
    for (const ch of String(value)) {
        const code = ch.charCodeAt(0);
        if (code <= 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0xa0) continue;
        out += ch;
    }
    return out;
}

/** Base64 raster images are legitimate inline content; everything else is not. */
const SAFE_RASTER_DATA_URL_RE = /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,[a-z0-9+/]+={0,2}$/i;

/**
 * True when a URL-bearing attribute value would load active content or leak to
 * an attacker-controlled origin in the exported document.
 *
 * @param {*} value attribute value
 * @param {boolean} [allowRasterImage] src/poster may keep base64 raster images
 */
export function isUnsafeExportUrl(value, allowRasterImage = false) {
    const normalized = stripIgnoredChars(decodeEntitiesForCheck(value).normalize("NFKC")).toLowerCase();
    if (!normalized) return false;
    if (allowRasterImage && SAFE_RASTER_DATA_URL_RE.test(normalized)) return false;
    if (/^(?:javascript|vbscript|data|file):/.test(normalized)) return true;
    // Protocol-relative (including backslash spellings browsers treat as
    // slashes) inherits the destination document scheme and leaks off-origin.
    if (/^[/\\][/\\]/.test(normalized)) return true;
    return false;
}

/** Regex-path URL attribute scrubber: drop the whole attribute when unsafe. */
function stripUrlAttr(attr) {
    const eq = attr.indexOf("=");
    const name = attr.slice(0, eq).trim().toLowerCase();
    let value = attr.slice(eq + 1).trim();
    if (value.length >= 2
        && ((value[0] === '"' && value.endsWith('"')) || (value[0] === "'" && value.endsWith("'")))) {
        value = value.slice(1, -1);
    }
    return isUnsafeExportUrl(value, name === "src" || name === "poster") ? "" : attr;
}

/** @param {string} [html] */
export function sanitizeExportedHtml(html) {
    const raw = String(html == null ? "" : html);

    if (typeof DOMParser === "undefined") {
        return raw
            .replace(ACTIVE_TAG_WITH_CONTENT_RE, "")
            .replace(ACTIVE_TAG_SELF_CLOSING_RE, "")
            .replace(/\son[a-z-]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
            .replace(/\s+srcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
            .replace(URL_ATTR_RE, stripUrlAttr);
    }

    const doc = new DOMParser().parseFromString(raw, "text/html");
    ACTIVE_TAGS.forEach(function (tag) {
        const nodes = doc.querySelectorAll(tag);
        for (let i = 0; i < nodes.length; i++) nodes[i].remove();
    });
    const all = doc.querySelectorAll("*");
    for (let j = 0; j < all.length; j++) {
        const el = all[j];
        const attrs = Array.from(el.attributes);
        for (let k = 0; k < attrs.length; k++) {
            const attr = attrs[k];
            const name = attr.name.toLowerCase();
            const value = attr.value || "";
            if (name.indexOf("on") === 0 || name === "srcdoc") {
                el.removeAttribute(attr.name);
            } else if (URL_ATTRS.has(name)
                && isUnsafeExportUrl(value, name === "src" || name === "poster")) {
                el.removeAttribute(attr.name);
            }
        }
    }
    return doc.body.innerHTML;
}
