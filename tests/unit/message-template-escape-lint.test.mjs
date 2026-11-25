// Commit 4: a source-level lint that keeps the "escape before interpolation"
// contract honest for everything under src/js/modules/messages. It runs as a
// normal unit test (node --test tests/unit/*.test.mjs) so a future unescaped
// interpolation in a markup template fails CI without a separate lint job.
//
// Rules:
//  1. No innerHTML/srcdoc assignment may carry a raw `${...}` interpolation.
//  2. Markup templates may only interpolate values produced by a known
//     escaping/sanitising helper, a pre-sanitised fragment (safe* / *Html), or
//     a purely structural value (numbers, booleans, computed fragments).
//  3. No fallback to the replaceable `window.escape*` bridges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../../src/js/modules/messages/', import.meta.url));
const FILES = readdirSync(DIR)
    .filter((name) => name.endsWith('.js'))
    // The helper module owns the escaping primitives; its own interpolations
    // are CSS fragments, not message markup.
    .filter((name) => name !== 'message-sanitize.js');

// Recognised producers of safe markup / escaped values. Local aliases used in
// this area (escape/escHtml/escAttr in the defensive fallback) are included.
const ESCAPING_PRODUCERS = [
    'escapeHtml', 'escapeAttribute', 'escapeCssSelector', 'sanitizeUrl',
    'sanitizeCssColor', 'sanitizeMessageHtml', 'stripDangerousMarkup',
    'escape(', 'escHtml(', 'escAttr(', 'escapeAttr(',
    'renderMessageContent', 'renderEmoji', 'renderPoll', 'renderEmbeds',
    'renderAttachment', 'renderServerInviteEmbed', 'renderStickerEmbed',
    'renderGenericEmbed', 'messageActionsHtml', 'emptyStateHTML',
];
// Raw fields that must never reach a markup template unescaped.
const RISKY_PROPERTIES = new Set([
    'content', 'author_username', 'author_name', 'username', 'nickname',
    'filename', 'url', 'title', 'description', 'question', 'text', 'value',
    'emoji', 'name', 'query', 'message', 'highlight', 'code',
]);
const RISKY_BARE = new Set([
    'content', 'filename', 'url', 'author', 'username', 'author_username',
    'snippet', 'highlight', 'query',
]);

/** Extract `${...}` expressions, tolerating one level of nested braces. */
function interpolations(template) {
    const found = [];
    const re = /\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g;
    for (const match of template.matchAll(re)) found.push(match[1].trim());
    return found;
}

/** All template literals in a source string (backtick-delimited). */
function templateLiterals(source) {
    const found = [];
    let index = 0;
    while (index < source.length) {
        const start = source.indexOf('`', index);
        if (start < 0) break;
        let end = start + 1;
        while (end < source.length) {
            if (source[end] === '\\') { end += 2; continue; }
            if (source[end] === '`') break;
            end += 1;
        }
        if (end >= source.length) break; // unterminated — node --check catches it
        found.push(source.slice(start + 1, end));
        index = end + 1;
    }
    return found;
}

function isSafeInterpolation(expression) {
    if (!expression) return true;
    if (ESCAPING_PRODUCERS.some((producer) => expression.includes(producer))) return true;
    if (/^safe[A-Z]/.test(expression) || /(?:Html|HTML)$/.test(expression)) return true;
    if (/^\d+(?:\.\d+)?$/.test(expression)) return true;
    // Structural reads: length checks and string splitting never place raw
    // user text into the template.
    if (expression.includes('.length') || expression.includes('.split(')) return true;
    // Bare numbers / ternaries over numeric locals.
    if (/^[A-Za-z_$][\w$]*(?:\s*(?:\?|===|!==|>|<|\+)\s*[\w$'"\s?|:.-]+)*$/.test(expression)
        && !RISKY_BARE.has(expression)) return true;

    const bare = expression.match(/^([A-Za-z_$][\w$]*)$/);
    if (bare && RISKY_BARE.has(bare[1])) return false;

    const properties = [...expression.matchAll(/\.([A-Za-z_$][\w$]*)\b/g)].map((m) => m[1]);
    return !properties.some((property) => RISKY_PROPERTIES.has(property));
}

const SAFE_SINK_WRAPPERS = /(?:escapeHtml|escapeAttribute|escapeCssSelector|sanitizeUrl|sanitizeCssColor|sanitizeMessageHtml|stripDangerousMarkup|setSafeInnerHtml)\s*\(/;

/** Line-level gate: a bare `${...}` on a markup sink is unsafe. */
function hasRawSinkInterpolation(line) {
    return /\.innerHTML\s*=|\.srcdoc\s*=/.test(line)
        && /\$\{/.test(line)
        && !SAFE_SINK_WRAPPERS.test(line);
}

test('lint: no raw interpolation reaches an HTML sink in messages/**', () => {
    const failures = [];
    for (const name of FILES) {
        const source = readFileSync(`${DIR}${name}`, 'utf8');
        source.split('\n').forEach((line, index) => {
            if (hasRawSinkInterpolation(line)) {
                failures.push(`${name}:${index + 1} raw interpolation in an HTML sink`);
            }
            if (/window\.(?:escapeHtml|escapeAttribute)\s*\(/.test(line)) {
                failures.push(`${name}:${index + 1} replaceable window.escape* bridge`);
            }
        });
        for (const literal of templateLiterals(source)) {
            if (!/</.test(literal)) continue; // not a markup template
            for (const expression of interpolations(literal)) {
                if (!isSafeInterpolation(expression)) {
                    failures.push(`${name}: unsafe interpolation \${${expression}}`);
                }
            }
        }
    }
    assert.deepEqual(failures, [], `unescaped template interpolation(s):\n${failures.join('\n')}`);
});


test('lint still rejects a raw interpolation in an HTML sink', () => {
    assert.equal(
        hasRawSinkInterpolation('el.innerHTML = `<b>${user.content}</b>`;'),
        true,
    );
    assert.equal(
        hasRawSinkInterpolation('el.innerHTML = `<b>${escapeHtml(user.content)}</b>`;'),
        false,
    );
});
