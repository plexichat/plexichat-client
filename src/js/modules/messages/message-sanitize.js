/**
 * Message-module HTML safety helpers.
 *
 * Every markup sink under src/js/modules/messages routes its values through
 * the canonical escapers in ui/sanitize.js. Re-exporting them from one place
 * gives the message modules a single import path and makes the "escape before
 * interpolation" contract explicit (and lintable — see
 * tests/unit/message-template-escape-lint.test.mjs).
 *
 * A second layer, stripDangerousMarkup(), neutralises any markup that still
 * survives escaping — event-handler attributes, javascript:/data: URLs and
 * nested active elements — before the string reaches an HTML sink.
 *
 * The window.* bridges are deliberately NOT consulted here: a missing or
 * replaced bridge must never be able to turn an escaped value back into live
 * markup. The statically imported implementations are always available.
 */
import {
    escapeHtml,
    escapeAttribute,
    escapeCssSelector,
    sanitizeUrl,
    sanitizeCssColor,
} from '../../ui/sanitize.js';

export { escapeHtml, escapeAttribute, escapeCssSelector, sanitizeUrl, sanitizeCssColor };

/** Elements that are never valid in a message and must be dropped wholesale. */
const DANGEROUS_TAGS = new Set([
    'script', 'iframe', 'object', 'embed', 'form', 'link', 'meta', 'base',
    'style', 'frame', 'frameset', 'applet', 'template', 'math',
    'foreignobject', 'animate', 'animatetransform', 'set', 'use',
]);

/** Text content must never emit SVG even though embed icons may. */
const TEXT_DANGEROUS_TAGS = new Set([...DANGEROUS_TAGS, 'svg']);

/** Attributes whose values are URLs and must pass the scheme gate. */
const URL_ATTRS = new Set([
    'href', 'src', 'srcdoc', 'action', 'formaction', 'poster',
    'xlink:href', 'background', 'cite', 'longdesc',
]);

const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
    tab: '\t', newline: '\n', nbsp: '\u00a0', colon: ':',
};

/** Decode HTML entities repeatedly so obfuscated `jav&#x61;script:` is caught. */
function decodeEntitiesForCheck(value) {
    let text = String(value ?? '');
    for (let pass = 0; pass < 4; pass += 1) {
        const next = text.replace(
            /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);?/g,
            (whole, entity) => {
                if (entity[0] === '#') {
                    const code = entity[1] === 'x' || entity[1] === 'X'
                        ? parseInt(entity.slice(2), 16)
                        : parseInt(entity.slice(1), 10);
                    return Number.isFinite(code) && code > 0 && code <= 0x10ffff
                        ? String.fromCodePoint(code)
                        : whole;
                }
                return NAMED_ENTITIES[entity.toLowerCase()] ?? whole;
            },
        );
        if (next === text) break;
        text = next;
    }
    return text;
}

/**
 * Normalise a URL for the safety gate: decode entities, apply Unicode NFKC
 * (full-width `ｊａｖａｓｃｒｉｐｔ:` becomes `javascript:`), strip control
 * characters and comment separators that browsers ignore, then lowercase.
 */
export function normalizeUrlForCheck(value) {
    return decodeEntitiesForCheck(value)
        .normalize('NFKC')
        .replace(/[^\x21-\x7e]/g, '')
        .toLowerCase();
}

/** True for schemes/forms that must never reach a src/href/srcdoc attribute. */
export function isUnsafeUrlValue(value) {
    const url = normalizeUrlForCheck(value);
    if (!url) return false;
    if (/^(?:javascript|vbscript|data|file):/.test(url)) return true;
    // Protocol-relative (including the backslash spellings browsers treat as
    // slashes) would inherit the document scheme and leak to an off-site host.
    if (/^[/\\][/\\]/.test(url)) return true;
    return false;
}

function scrubStyle(value, changed) {
    const raw = String(value ?? '');
    if (/(?:javascript|vbscript|expression\s*\()/i.test(raw)) {
        changed.value = true;
        return '';
    }
    return raw;
}

function scrubAttributes(element, changed) {
    for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase();
        let unsafe = false;
        if (name.startsWith('on')) {
            unsafe = true;
        } else if (name === 'srcdoc') {
            unsafe = true;
        } else if (URL_ATTRS.has(name) && isUnsafeUrlValue(attr.value)) {
            unsafe = true;
        } else if (name === 'style') {
            const clean = scrubStyle(attr.value, changed);
            if (clean !== attr.value) {
                element.setAttribute(attr.name, clean);
                changed.value = true;
            }
            continue;
        }
        if (unsafe) {
            element.removeAttribute(attr.name);
            changed.value = true;
        }
    }
}

/**
 * Neutralise active markup in a string of HTML. The string is parsed in an
 * inert <template>; only when something was actually removed is it
 * re-serialised, so already-clean renderer output is returned byte-for-byte.
 */
export function stripDangerousMarkup(html) {
    if (!html) return html || '';
    const source = String(html);
    // Cheap pre-filter: no risk marker means there is nothing to scrub.
    if (!/[<]/.test(source)) return source;

    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return regexScrub(source);
    }

    let template;
    try {
        template = document.createElement('template');
        if (!template.content) return regexScrub(source);
        template.innerHTML = source;
    } catch {
        return regexScrub(source);
    }

    const changed = { value: false };
    const elements = [...template.content.querySelectorAll('*')];
    for (const element of elements) {
        if (!element.parentNode) continue;
        const tag = String(element.localName || element.tagName || '').toLowerCase();
        scrubAttributes(element, changed);
        if (TEXT_DANGEROUS_TAGS.has(tag)) {
            element.parentNode.removeChild(element);
            changed.value = true;
            continue;
        }
        // Nested anchors produce interactive-element confusion; the inner one
        // is kept as text but must never carry a destination.
        if (tag === 'a' && element.getAttribute('href')) {
            let parent = element.parentNode;
            while (parent && parent !== template.content) {
                if (String(parent.localName || parent.tagName || '').toLowerCase() === 'a') {
                    element.removeAttribute('href');
                    changed.value = true;
                    break;
                }
                parent = parent.parentNode;
            }
        }
    }
    return changed.value ? template.innerHTML : source;
}

/** Conservative fallback for environments without a DOM template. */
function regexScrub(html) {
    let out = html.replace(/<[^>]*>/g, (tag) => {
        let clean = tag;
        if (/<\s*\/?\s*(?:script|iframe|object|embed|form|link|meta|base|style|foreignobject|animate|set|use)\b/i.test(clean)) {
            return '';
        }
        clean = clean.replace(/\s+on[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
        clean = clean.replace(/\s+(?:href|src|srcdoc|action|formaction|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*')/gi, (attr) => {
            const value = attr.replace(/^[^=]*=\s*['"]?|['"]?$/g, '');
            return isUnsafeUrlValue(value) ? '' : attr;
        });
        return clean;
    });
    if (/javascript\s*:/i.test(out) || /on[a-z]+\s*=/i.test(out)) {
        // Last-resort neutralisation: a raw `javascript:` or handler-shaped
        // token that survived parsing must not stay live.
        out = out.replace(/javascript\s*:/gi, 'javascript&#58;');
        out = out.replace(/\son[a-z]+\s*=/gi, ' data-scrubbed-on=');
    }
    return out;
}

/**
 * Assign already-escaped, module-generated markup to an element. Every
 * dynamic HTML sink in this area calls this helper so the sanitisation layer
 * cannot be bypassed by adding a new assignment site.
 *
 * @param {Element|null} element
 * @param {string} html trusted, already-escaped markup
 */
export function setSafeInnerHtml(element, html) {
    if (!element) return;
    element.innerHTML = html == null ? '' : stripDangerousMarkup(String(html));
}
