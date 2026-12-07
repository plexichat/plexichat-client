/**
 * Message-module HTML safety helpers.
 *
 * Every markup sink under src/js/modules/messages routes its values through
 * the canonical escapers in ui/sanitize.js. Re-exporting them from one place
 * gives the message modules a single import path and makes the "escape before
 * interpolation" contract explicit (and lintable — see
 * tests/unit/message-template-escape-lint.test.mjs).
 *
 * Two defence layers sit behind setSafeInnerHtml():
 *  * stripDangerousMarkup() — removes event handlers, javascript:/data: URLs
 *    and active elements (script/iframe/...) from any parsed markup.
 *  * sanitizeMessageHtml() — the strict allowlist used for embeds,
 *    attachments and polls: only the tags/attributes the UI actually emits
 *    survive, plus quote-safe escaping of their values.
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

/**
 * Presence status is server-controlled (REST presence + gateway
 * PRESENCE_UPDATE) and the message renderers echo it into CSS class names —
 * both the static `class="presence-dot ${…}"` sink in message-renderer.js and
 * the `dot.className = …` sink in message-ui.js. Without validation a value
 * such as `"online hidden admin-badge"` injects arbitrary class tokens into
 * every message row, enabling UI redressing (hiding security-relevant UI) —
 * the same sink already hardened in members.js / user-panel.js /
 * websocket-dispatch.js, which the message module previously missed.
 * Restrict the value to the tokens the client actually styles; anything else
 * (including `invisible`) degrades to the long-standing `offline` fallback.
 */
const PRESENCE_CLASS_TOKENS = new Set(['online', 'idle', 'dnd', 'offline']);
export function sanitizePresenceClass(status) {
    return PRESENCE_CLASS_TOKENS.has(status) ? status : 'offline';
}

/**
 * Active elements that are never valid in a message and must be dropped
 * wholesale. SVG itself is allowed in the embed allowlist (attachment icons
 * use it) but never in plain message text.
 */
const DANGEROUS_TAGS = new Set([
    'script', 'iframe', 'object', 'embed', 'form', 'link', 'meta', 'base',
    'style', 'frame', 'frameset', 'applet', 'template', 'math',
    'foreignobject', 'animate', 'animatetransform', 'set', 'use',
]);

/** Text content must never emit SVG even though embed icons may. */
const TEXT_DANGEROUS_TAGS = new Set([...DANGEROUS_TAGS, 'svg']);

/**
 * Allowlist of tags a rendered message (including embeds/attachments) may
 * contain. Anything outside this set is removed with its subtree.
 */
const ALLOWED_TAGS = new Set([
    'a', 'abbr', 'audio', 'b', 'blockquote', 'br', 'button', 'circle', 'code',
    'del', 'div', 'em', 'g', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i',
    // `mark` is the wrapper search-result highlighting restores around a
    // matched term. It is a non-active semantic tag with no execution sink
    // (attributes are still scrubbed below), and dropping it used to delete the
    // matched term's text along with the tag — leaving a hole in the snippet.
    'img', 'input', 'label', 'li', 'line', 'mark', 'ol', 'p', 'path', 'polyline',
    'polygon', 'pre', 'rect', 's', 'small', 'source', 'span', 'strong', 'sub',
    'sup', 'svg', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul',
    'video',
]);

/**
 * Allowlist of attributes. `data-*` is allowed as a pattern (message ids,
 * attachment hashes, poll option ids, …) but never used as an execution sink.
 * `on*` is rejected by construction; there is no "on" entry here.
 */
const ALLOWED_ATTRS = new Set([
    'class', 'id', 'role', 'tabindex', 'title', 'aria-label', 'aria-labelledby',
    'aria-hidden', 'aria-pressed', 'aria-checked', 'aria-roledescription', 'aria-live',
    'aria-expanded', 'aria-controls', 'aria-describedby',
    // `name` is intentionally absent: named form controls are a DOM-clobbering
    // primitive and no message/embed/attachment renderer emits one.
    'type', 'value', 'disabled', 'checked', 'readonly', 'min', 'max',
    'step', 'placeholder', 'maxlength', 'for',
    'href', 'target', 'rel', 'download', 'src', 'alt', 'loading', 'poster',
    'controls', 'preload', 'width', 'height', 'colspan', 'rowspan',
    'viewbox', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
    'stroke-linejoin', 'xmlns', 'preserveaspectratio',
    'style',
]);

/** Attributes whose values are URLs and must pass the scheme gate. */
const URL_ATTRS = new Set([
    'href', 'src', 'srcdoc', 'action', 'formaction', 'poster',
    'xlink:href', 'background', 'cite', 'longdesc',
]);

/** Inline-style properties the message UI emits, with their value grammar. */
const SAFE_STYLE_PROPERTIES = new Set([
    'width', 'height', 'max-width', 'max-height', 'min-width', 'min-height',
    'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
    'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
]);

const SAFE_CSS_COLOR_FALLBACK = '';

const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
    tab: '\t', newline: '\n', nbsp: '\u00a0', colon: ':',
    // Other HTML5 named entities the browser decodes on innerHTML assignment.
    // `equals` matters for `onerror&equals;alert(1)` (a live handler once the
    // entity is decoded), `sol` for `&sol;&sol;evil.example` authorities.
    equals: '=', sol: '/', num: '#',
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

/** Allow only the tiny subset of CSS the message renderers actually emit. */
export function sanitizeStyleValue(value) {
    const raw = String(value ?? '');
    const declarations = raw.split(';').map((part) => part.trim()).filter(Boolean);
    const clean = [];
    for (const declaration of declarations) {
        const colon = declaration.indexOf(':');
        if (colon < 0) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        const rawValue = declaration.slice(colon + 1).trim();
        if (/(?:javascript|vbscript|expression\s*\()/i.test(declaration)) continue;
        if (property === 'object-fit') {
            if (/^(?:contain|cover|fill|none|scale-down)$/i.test(rawValue)) {
                clean.push(`object-fit: ${rawValue.toLowerCase()}`);
            }
            continue;
        }
        if (property === 'background' || property === 'background-color'
            || property === 'color' || property === 'border-left-color') {
            const color = sanitizeCssColor(rawValue, SAFE_CSS_COLOR_FALLBACK);
            if (color) clean.push(`${property}: ${color}`);
            continue;
        }
        if (SAFE_STYLE_PROPERTIES.has(property)
            && /^\d+(?:\.\d+)?(?:px|%|em|rem)?$/i.test(rawValue)) {
            clean.push(`${property}: ${rawValue.toLowerCase()}`);
        }
    }
    return clean.join('; ');
}

function scrubAttributes(element, changed, allowlist) {
    for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase();
        let unsafe = false;
        if (name.startsWith('on') || name === 'srcdoc') {
            unsafe = true;
        } else if (URL_ATTRS.has(name) && isUnsafeUrlValue(attr.value)) {
            unsafe = true;
        } else if (name === 'style') {
            const clean = sanitizeStyleValue(attr.value);
            if (clean !== attr.value) {
                if (clean) element.setAttribute(attr.name, clean);
                else element.removeAttribute(attr.name);
                changed.value = true;
            }
            continue;
        } else if (allowlist && !ALLOWED_ATTRS.has(name) && !name.startsWith('data-')) {
            unsafe = true;
        }
        if (unsafe) {
            element.removeAttribute(attr.name);
            changed.value = true;
        }
    }
}

/**
 * Bounded LRU memo for the DOM-based sanitizer.
 *
 * `sanitizeMessageHtml` is the single sink behind `setSafeInnerHtml`, which
 * every message render funnels through — including a full `html.join("")` of
 * the visible message list. That path parses the markup into an inert
 * `<template>`, walks every element and re-scrubs every attribute on each
 * call, which is by far the most expensive step in a paint. The derivation is
 * pure: its output depends only on the input string and the (session-stable)
 * DOM implementation, never on the clock or the signed-in account.
 *
 * SECURITY: the key is the FULL input string, never a hash or prefix, so two
 * distinct inputs cannot collide and a hit can only return the output the very
 * same sanitizer produced earlier. The complete allowlist pass still runs on
 * every miss — memoization never bypasses a guard. Oversized inputs are still
 * sanitized in full but deliberately not retained, so a hostile/oversized
 * payload cannot pin large strings in memory. The no-DOM `regexScrub` fallback
 * is never cached because its result is environment-dependent.
 */
export const SANITIZE_MEMO_CAP = 128;
/** Inputs longer than this are sanitized in full but never cached. */
export const SANITIZE_MEMO_MAX_KEY_LENGTH = 4096;
export const sanitizeMemoCache = new Map();
export const sanitizeMemoStats = { hits: 0, misses: 0, evictions: 0, skipped: 0 };

/** Test/maintenance helper: drop every memoized sanitization and its counters. */
export function clearSanitizeMemo() {
    sanitizeMemoCache.clear();
    sanitizeMemoStats.hits = 0;
    sanitizeMemoStats.misses = 0;
    sanitizeMemoStats.evictions = 0;
    sanitizeMemoStats.skipped = 0;
}

/** Test/diagnostic snapshot of the memo. */
export function getSanitizeMemoStats() {
    return {
        size: sanitizeMemoCache.size,
        cap: SANITIZE_MEMO_CAP,
        hits: sanitizeMemoStats.hits,
        misses: sanitizeMemoStats.misses,
        evictions: sanitizeMemoStats.evictions,
        skipped: sanitizeMemoStats.skipped,
    };
}

/**
 * Parse markup in an inert <template> and scrub it in place. Only the tags,
 * attributes and URLs permitted above survive. When nothing needed removing
 * the original string is returned, so clean renderer output is byte-for-byte
 * unchanged (important for tests and for CSS that depends on exact markup).
 *
 * Exported un-memoized so tests can pin output parity and a benchmark can
 * measure the "before" cost against the memoized `sanitizeMessageHtml` path.
 */
export function sanitizeMessageHtmlUncached(html) {
    if (!html) return html || '';
    const source = String(html);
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
        scrubAttributes(element, changed, true);
        if (DANGEROUS_TAGS.has(tag) || !ALLOWED_TAGS.has(tag)) {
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

/**
 * Memoized entry point used by every message markup sink. Identical markup is
 * sanitized once and reused; the full allowlist pass still runs on each miss.
 */
export function sanitizeMessageHtml(html) {
    if (!html) return html || '';
    const source = String(html);
    if (!/[<]/.test(source)) return source;

    // Only the deterministic DOM path is safe to cache. The no-DOM fallback
    // and oversized values are still fully sanitized, just not retained.
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return regexScrub(source);
    }
    if (source.length > SANITIZE_MEMO_MAX_KEY_LENGTH) {
        sanitizeMemoStats.skipped += 1;
        return sanitizeMessageHtmlUncached(source);
    }

    const hit = sanitizeMemoCache.get(source);
    if (hit !== undefined) {
        sanitizeMemoStats.hits += 1;
        // Refresh LRU recency; the sanitized string is immutable.
        sanitizeMemoCache.delete(source);
        sanitizeMemoCache.set(source, hit);
        return hit;
    }
    sanitizeMemoStats.misses += 1;
    const out = sanitizeMessageHtmlUncached(source);
    if (sanitizeMemoCache.size >= SANITIZE_MEMO_CAP) {
        const oldest = sanitizeMemoCache.keys().next().value;
        if (oldest !== undefined) {
            sanitizeMemoCache.delete(oldest);
            sanitizeMemoStats.evictions += 1;
        }
    }
    sanitizeMemoCache.set(source, out);
    return out;
}

/**
 * Active-markup-only scrubber (no tag allowlist) used for message text.
 *
 * Un-memoized implementation: parses the markup into an inert <template>,
 * walks every element and re-scrubs every attribute on each call. Exported so
 * tests can pin output parity and a benchmark can measure the "before" cost
 * against the memoized `stripDangerousMarkup` entry point.
 */
export function stripDangerousMarkupUncached(html) {
    if (!html) return html || '';
    const source = String(html);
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
    for (const element of [...template.content.querySelectorAll('*')]) {
        if (!element.parentNode) continue;
        const tag = String(element.localName || element.tagName || '').toLowerCase();
        scrubAttributes(element, changed, false);
        if (TEXT_DANGEROUS_TAGS.has(tag)) {
            element.parentNode.removeChild(element);
            changed.value = true;
        }
    }
    return changed.value ? template.innerHTML : source;
}

/**
 * Bounded LRU memo for the DOM-based text scrubber.
 *
 * `renderMessageContent()` funnels its FINISHED html through
 * `stripDangerousMarkup()` on every render (as do `renderEmoji()` and
 * `autoRenderInviteEmbed()`). That step parses the whole message into an inert
 * <template> and walks every element — by far the most expensive single step
 * in a paint — yet the derivation is pure: its output depends only on the
 * input string and the (session-stable) DOM implementation, never on the
 * clock, origin or signed-in account. Repeated renders of identical markup
 * therefore skip the full parse.
 *
 * SECURITY: the key is the FULL input string, never a hash or prefix, so two
 * distinct inputs cannot collide and a hit can only return exactly what this
 * same scrubber produced earlier. The complete attribute/allowlist pass still
 * runs on every miss — memoization never bypasses a guard. Oversized inputs
 * are sanitized in full but deliberately not retained, so a hostile/oversized
 * payload cannot pin large strings in memory. The no-DOM `regexScrub` fallback
 * is never cached because its result is environment-dependent.
 */
export const STRIP_MEMO_CAP = 128;
/** Inputs longer than this are scrubbed in full but never cached. */
export const STRIP_MEMO_MAX_KEY_LENGTH = 4096;
export const stripMemoCache = new Map();
export const stripMemoStats = { hits: 0, misses: 0, evictions: 0, skipped: 0 };

/** Test/maintenance helper: drop every memoized scrub and its counters. */
export function clearStripMemo() {
    stripMemoCache.clear();
    stripMemoStats.hits = 0;
    stripMemoStats.misses = 0;
    stripMemoStats.evictions = 0;
    stripMemoStats.skipped = 0;
}

/** Test/diagnostic snapshot of the memo. */
export function getStripMemoStats() {
    return {
        size: stripMemoCache.size,
        cap: STRIP_MEMO_CAP,
        hits: stripMemoStats.hits,
        misses: stripMemoStats.misses,
        evictions: stripMemoStats.evictions,
        skipped: stripMemoStats.skipped,
    };
}

/** Memoized entry point used by every message-text scrub sink. */
export function stripDangerousMarkup(html) {
    if (!html) return html || '';
    const source = String(html);
    if (!/[<]/.test(source)) return source;

    // Only the deterministic DOM path is safe to cache. The no-DOM fallback
    // and oversized values are still fully scrubbed, just not retained.
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return regexScrub(source);
    }
    if (source.length > STRIP_MEMO_MAX_KEY_LENGTH) {
        stripMemoStats.skipped += 1;
        return stripDangerousMarkupUncached(source);
    }

    const hit = stripMemoCache.get(source);
    if (hit !== undefined) {
        stripMemoStats.hits += 1;
        // Refresh LRU recency; the scrubbed string is immutable.
        stripMemoCache.delete(source);
        stripMemoCache.set(source, hit);
        return hit;
    }
    stripMemoStats.misses += 1;
    const out = stripDangerousMarkupUncached(source);
    if (stripMemoCache.size >= STRIP_MEMO_CAP) {
        const oldest = stripMemoCache.keys().next().value;
        if (oldest !== undefined) {
            stripMemoCache.delete(oldest);
            stripMemoStats.evictions += 1;
        }
    }
    stripMemoCache.set(source, out);
    return out;
}

/**
 * Conservative fallback for environments without a DOM template.
 *
 * SECURITY: this path runs when `document` is unavailable (e.g. SSR), so it
 * cannot lean on the HTML parser. It must never "neutralise" a dangerous token
 * by entity-encoding it: the browser decodes entities *again* when the string
 * is finally assigned to innerHTML, so `javascript&#58;` becomes a live
 * `javascript:` href and `onerror&#61;` becomes a live handler. Unsafe
 * attributes are removed outright, in every quoting style the HTML parser
 * accepts, and the safety decisions are made on the entity-DECODED value —
 * the same value the browser will act on. Anything still scriptable after the
 * attribute pass drops the whole tag (fail closed); rewriting is not safe
 * because entity decoding is reversible.
 */
function regexScrub(html) {
    const source = String(html);
    return source.replace(/<[^>]*>/g, (tag) => {
        // Decode only for the decisions below; never emit the decoded form —
        // escaped text such as `&lt;` must stay escaped in the output.
        const decodedTag = decodeEntitiesForCheck(tag);
        if (/<\s*\/?\s*(?:script|iframe|object|embed|form|link|meta|base|style|foreignobject|animate|set|use)\b/i.test(decodedTag)) {
            return '';
        }

        let clean = tag;
        // Event handlers: `on...=` with whitespace OR '/' as the separator
        // (`<img/onerror=...>` is a live handler) and quoted/unquoted values.
        clean = clean.replace(/[\s/]+on[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
        // URL-bearing attributes: quoted, single-quoted AND unquoted values
        // (the old pattern only checked quoted ones, so a bare
        // `href=javascript:...` survived). Check the decoded value to match
        // what the browser sees after it decodes entities on assignment.
        clean = clean.replace(/[\s/]+(?:href|src|srcdoc|action|formaction|xlink:href|background|cite|longdesc)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (attr, dq, sq, uq) => {
            const value = dq ?? sq ?? uq ?? '';
            return isUnsafeUrlValue(decodeEntitiesForCheck(value)) ? '' : attr;
        });

        // Fail closed on anything we could not parse/remove (split attribute
        // names, entity-encoded '=' in `on...`, unusual separators, ...).
        const stillDecoded = decodeEntitiesForCheck(clean);
        if (/javascript\s*:/i.test(stillDecoded) || /[\s/]on[a-z-]+\s*=/i.test(stillDecoded)) return '';
        return clean;
    });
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
    element.innerHTML = html == null ? '' : sanitizeMessageHtml(String(html));
}
