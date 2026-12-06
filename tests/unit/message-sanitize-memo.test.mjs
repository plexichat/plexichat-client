// Regression test for the bounded LRU memo on the message HTML sanitizer.
// The sanitizer is the single sink behind every message markup render and
// re-parses the whole fragment into an inert <template> on every call. This
// pins the security contract on both the cached and un-cached paths, proves
// repeat renders become hits, and measures the before/after DOM-parse cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    sanitizeMessageHtml,
    sanitizeMessageHtmlUncached,
    sanitizeMemoCache,
    sanitizeMemoStats,
    SANITIZE_MEMO_CAP,
    SANITIZE_MEMO_MAX_KEY_LENGTH,
    clearSanitizeMemo,
    getSanitizeMemoStats,
} = await import('../../src/js/modules/messages/message-sanitize.js');

const CLEAN = '<div class="message-embed" data-message-id="m1">'
    + '<a href="https://ok.example" target="_blank" rel="noopener">ok</a>'
    + '<img src="/api/v1/media/x.png" alt="pic" loading="lazy"></div>';
const DIRTY = '<div class="x" onclick="alert(1)" data-attachment-hash="ok">'
    + '<script>alert(2)</script><iframe src="https://evil.example"></iframe>'
    + '<svg onload="alert(3)"><animate onbegin="alert(4)"></animate></svg>'
    + '<a href="javascript:alert(5)" style="color:red">x</a>'
    + '<img src="data:text/html,<svg onload=alert(6)>" onerror="alert(7)">'
    + '<form action="/steal"><input type="text"></form></div>';
const NESTED_ANCHOR = '<a href="https://outer.example"><a href="https://inner.example">two</a></a>';

const parse = (html) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    return host;
};
const assertSafe = (html) => {
    const host = parse(html);
    assert.equal(host.querySelectorAll('script, iframe, form, animate, [onclick], [onload], [onbegin], [onerror]').length, 0);
    assert.equal(host.querySelectorAll('a[href^="javascript:"], img[src^="data:text/html"]').length, 0);
};

test('memoized sanitizer is byte-for-byte identical to the guarded original', () => {
    clearSanitizeMemo();
    for (const input of [CLEAN, DIRTY, NESTED_ANCHOR, '<p>plain</p>', '', 'no tags here']) {
        assert.equal(sanitizeMessageHtml(input), sanitizeMessageHtmlUncached(input));
    }
    // Both paths must still strip active markup — memoization bypasses no guard.
    assertSafe(sanitizeMessageHtml(DIRTY));
    assertSafe(sanitizeMessageHtmlUncached(DIRTY));
    assertSafe(sanitizeMessageHtml(NESTED_ANCHOR));
});

test('repeat renders are cache hits and do not re-run the DOM scrub', () => {
    clearSanitizeMemo();
    const first = sanitizeMessageHtml(DIRTY);
    assert.equal(sanitizeMemoStats.misses, 1);
    assert.equal(sanitizeMemoStats.hits, 0);

    for (let i = 0; i < 50; i += 1) assert.equal(sanitizeMessageHtml(DIRTY), first);
    assert.equal(sanitizeMemoStats.misses, 1, 'repeats must not re-sanitize');
    assert.equal(sanitizeMemoStats.hits, 50);

    // A different input is a different key; no stale value is returned.
    const other = sanitizeMessageHtml(CLEAN);
    assert.notEqual(other, first);
    assert.equal(sanitizeMemoStats.misses, 2);
});

test('memo is bounded by entry count and never retains oversized payloads', () => {
    clearSanitizeMemo();
    for (let i = 0; i < SANITIZE_MEMO_CAP + 40; i += 1) {
        sanitizeMessageHtml(`<div class="row-${i}">x</div>`);
    }
    assert.equal(sanitizeMemoCache.size, SANITIZE_MEMO_CAP);
    assert.ok(getSanitizeMemoStats().evictions >= 40);

    clearSanitizeMemo();
    const huge = '<div>' + 'x'.repeat(SANITIZE_MEMO_MAX_KEY_LENGTH + 1) + '<img src=x onerror=alert(1)></div>';
    assert.equal(sanitizeMessageHtml(huge), sanitizeMessageHtmlUncached(huge), 'oversized input still sanitized in full');
    assert.equal(sanitizeMemoCache.size, 0, 'oversized input must not be retained');
    assert.equal(sanitizeMemoStats.skipped, 1);

    clearSanitizeMemo();
    assert.equal(sanitizeMemoCache.size, 0);
    assert.equal(sanitizeMessageHtml(CLEAN), sanitizeMessageHtmlUncached(CLEAN));
});

test('before/after: N renders drop from N DOM parses to one', () => {
    const hadOwn = Object.prototype.hasOwnProperty.call(document, 'createElement');
    const original = document.createElement;
    let templates = 0;
    const countTemplates = (fn) => {
        templates = 0;
        document.createElement = function (tag, ...rest) {
            if (String(tag).toLowerCase() === 'template') templates += 1;
            return original.call(this, tag, ...rest);
        };
        try {
            fn();
        } finally {
            if (hadOwn) document.createElement = original;
            else delete document.createElement;
        }
        return templates;
    };

    const N = 20;
    // "Before": the un-memoized derivation parses the full fragment every call.
    const before = countTemplates(() => {
        for (let i = 0; i < N; i += 1) sanitizeMessageHtmlUncached(DIRTY);
    });
    // "After": the memoized entry point parses once, then serves hits.
    clearSanitizeMemo();
    const after = countTemplates(() => {
        for (let i = 0; i < N; i += 1) sanitizeMessageHtml(DIRTY);
    });

    assert.equal(before, N, 'un-memoized path parses once per render');
    assert.ok(after < before, 'memoized path must do strictly less DOM work');
    assert.equal(after, 1, 'memoized path parses only once for identical markup');
});
