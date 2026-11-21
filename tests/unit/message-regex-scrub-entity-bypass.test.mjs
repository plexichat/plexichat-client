// Regression: the no-DOM fallback sanitizer used to "neutralise" a scriptable
// URL by rewriting javascript: -> javascript&#58; and an on-handler into a
// data-* attribute. Both are reversible: the browser decodes the entity again
// when the string is assigned to innerHTML, so a bare `href=javascript:...`
// (the old URL regex only inspected quoted values) and `<img/onerror=...>`
// (the old handler regex only accepted whitespace as the separator) came back
// live. The fallback must remove unsafe attributes outright, judge values
// after entity decoding, and fail closed on anything still scriptable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    sanitizeMessageHtml,
    stripDangerousMarkup,
    clearSanitizeMemo,
    clearStripMemo,
} = await import('../../src/js/modules/messages/message-sanitize.js');

const realDocument = globalThis.document;

/** Run the no-DOM (regexScrub) fallback and restore the DOM afterwards. */
function scrubWithoutDom(fn, html) {
    clearSanitizeMemo();
    clearStripMemo();
    globalThis.document = undefined;
    try {
        return fn(html);
    } finally {
        globalThis.document = realDocument;
    }
}

/** True when a string, once parsed as HTML, contains a live XSS sink. */
function hasLiveSink(html) {
    const host = document.createElement('div');
    host.innerHTML = html;
    for (const el of host.querySelectorAll('*')) {
        for (const attr of [...el.attributes]) {
            const name = attr.name.toLowerCase();
            if (name.startsWith('on')) return true;
            if (['href', 'src', 'srcdoc', 'formaction', 'xlink:href'].includes(name)) {
                let protocol = '';
                try { protocol = new URL(attr.value, 'https://plexichat.example').protocol; } catch { /* inert */ }
                if (protocol === 'javascript:' || protocol === 'data:' || protocol === 'vbscript:') return true;
            }
        }
    }
    return false;
}

const BYPASS_PAYLOADS = [
    '<a href=javascript:alert(1)>x</a>',
    '<a href=javascript&#58;alert(1)>x</a>',
    '<a href=&Tab;javascript:alert(1)>x</a>',
    '<a href=javascript&colon;alert(1)>x</a>',
    '<a href=javascript:alert(1) onclick=alert(2)>x</a>',
    '<img/onerror=alert(1)>',
    '<img src=x onerror&#61;alert(1)>',
    '<img src=x onerror&equals;alert(1)>',
    '<a href=//evil.example/x>click</a>',
    '<a href=\\evil.example/x>click</a>',
    '<iframe src=javascript:alert(1)></iframe>',
];

test('no-DOM sanitizer never emits a reversible javascript: or event handler', () => {
    for (const payload of BYPASS_PAYLOADS) {
        for (const fn of [sanitizeMessageHtml, stripDangerousMarkup]) {
            const out = scrubWithoutDom(fn, payload);
            assert.ok(!hasLiveSink(out), `${fn.name}: ${payload} -> ${out}`);
        }
    }
});

test('no-DOM sanitizer keeps safe markup and text intact', () => {
    const safe = '<a href="https://example.com/x?a=1&amp;b=2" title="hi">link</a> <strong>bold</strong> &lt;tag&gt;';
    const out = scrubWithoutDom(sanitizeMessageHtml, safe);
    assert.ok(out.includes('<strong>bold</strong>'), 'safe bold tag survives');
    assert.ok(out.includes('&lt;tag&gt;'), 'escaped text stays escaped');
    assert.ok(!hasLiveSink(out), 'safe markup stays inert');
    const host = document.createElement('div');
    host.innerHTML = out;
    const anchor = host.querySelector('a');
    assert.ok(anchor, 'safe anchor survives');
    assert.equal(anchor.getAttribute('href'), 'https://example.com/x?a=1&b=2');
});
