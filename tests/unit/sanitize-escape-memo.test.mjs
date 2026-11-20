import test from 'node:test';
import assert from 'node:assert/strict';

import {
    escapeHtml,
    escapeAttribute,
    escapeHtmlCache,
    escapeAttributeCache,
    escapeMemoStats,
    ESCAPE_MEMO_CAP,
    ESCAPE_MEMO_MAX_KEY_LENGTH,
    clearEscapeMemo,
    resetEscapeMemoStats,
} from '../../src/js/ui/sanitize.js';

// The original, un-memoized replace chains — the security contract the memo
// must preserve byte-for-byte on every miss and every hit.
const refHtml = (text) => String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const refAttr = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const XSS_PAYLOADS = [
    '<img src=x onerror=alert(1)>',
    '"><svg/onload=alert(1)>',
    "';alert(1);//",
    '&amp; already & entity',
    'javascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD4=',
    'caf\u00e9 \u2603 \ud83d\ude00',
    'line\nbreak\ttab',
    null,
    undefined,
    0,
    false,
];

test('memoized escapers are byte-for-byte identical to the guarded originals', () => {
    clearEscapeMemo();
    for (const payload of XSS_PAYLOADS) {
        assert.equal(escapeHtml(payload), refHtml(payload), `escapeHtml(${String(payload)})`);
        assert.equal(escapeAttribute(payload), refAttr(payload), `escapeAttribute(${String(payload)})`);
    }
    // Cross-kind isolation: both escapers may be used on the same field; each
    // keeps its own cache so a hit for one can never hand back the other's entry.
    const raw = `a'b"c<d>e&f`;
    clearEscapeMemo();
    assert.equal(escapeHtml(raw), refHtml(raw));
    assert.equal(escapeAttribute(raw), refAttr(raw));
    assert.equal(escapeHtmlCache.size, 1);
    assert.equal(escapeAttributeCache.size, 1);
    assert.equal(escapeHtmlCache.get(raw), refHtml(raw));
    assert.equal(escapeAttributeCache.get(raw), refAttr(raw));
});

test('repeat renders are cache hits and do not recompute the escape chain', () => {
    clearEscapeMemo();
    resetEscapeMemoStats();
    const value = 'repeat-user-id';
    const first = escapeHtml(value);
    assert.equal(escapeMemoStats.misses, 1);
    assert.equal(escapeMemoStats.hits, 0);

    for (let i = 0; i < 50; i += 1) assert.equal(escapeHtml(value), first);
    assert.equal(escapeMemoStats.misses, 1, 'repeats must not re-run the replace chain');
    assert.equal(escapeMemoStats.hits, 50);

    // Number/string inputs that canonicalize to the same string share an entry.
    assert.equal(escapeHtml(42), escapeHtml('42'));
    assert.equal(escapeMemoStats.misses, 2);
});

test('memo is bounded by entry count and refuses to retain large payloads', () => {
    clearEscapeMemo();
    for (let i = 0; i < ESCAPE_MEMO_CAP + 40; i += 1) {
        escapeHtml(`row-${i}`);
    }
    assert.equal(escapeHtmlCache.size, ESCAPE_MEMO_CAP);

    clearEscapeMemo();
    const huge = 'x'.repeat(ESCAPE_MEMO_MAX_KEY_LENGTH + 1) + '<img src=x onerror=1>';
    assert.equal(escapeHtml(huge), refHtml(huge), 'long values are still escaped in full');
    assert.equal(escapeHtmlCache.size, 0, 'long values must not be retained');

    clearEscapeMemo();
    assert.equal(escapeHtmlCache.size, 0);
    assert.equal(escapeHtml('fresh'), refHtml('fresh'));
});
