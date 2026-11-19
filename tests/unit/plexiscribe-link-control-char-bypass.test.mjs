// Stored-XSS regression: the WHATWG URL parser removes TAB/LF/CR from a URL
// before interpreting its scheme. A scheme allowlist applied to the raw string
// can therefore be bypassed with `java\nscript:...`: it does not match
// /^[a-z][a-z0-9+.-]*:/, but the browser resolves the <a href> to `javascript:`
// and clicking it executes script in the application origin. PlexiScribe
// documents are shared/collaborative, so a link mark authored by one user can
// be rendered for another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { stripUrlControlChars } = await import(
    '../../src/js/plexiscribe/url-href.js'
);
const { sanitizeLinkHref } = await import(
    '../../src/js/plexiscribe/editor.js'
);
const { sanitizeMarks } = await import(
    '../../src/js/plexiscribe/document.js'
);
const { wrapSelectionInLink } = await import(
    '../../src/js/plexiscribe/format.js'
);

// Payloads that evade a raw-string scheme regex but are scriptable once the
// browser normalizes the URL. NUL is included because the URL parser also
// strips leading C0 controls.
const PAYLOADS = [
    'java\nscript:alert(1)',
    'java\tscript:alert(1)',
    'java\rscript:alert(1)',
    'data\n:text/html,<svg onload=alert(1)>',
    'vbscript\n:msgbox(1)',
    'file\n:///etc/passwd',
    '\x00javascript:alert(1)',
];

test('premise: the browser URL parser normalizes a control-char scheme', () => {
    assert.equal(new URL('java\nscript:alert(1)').protocol, 'javascript:');
    assert.equal(new URL('data\n:text/html,x').protocol, 'data:');
});

test('stripUrlControlChars removes C0/DEL but leaves ordinary URLs intact', () => {
    assert.equal(stripUrlControlChars('java\nscript:alert(1)'), 'javascript:alert(1)');
    assert.equal(stripUrlControlChars('https://example.com/a?b=1\t2'), 'https://example.com/a?b=12');
    assert.equal(stripUrlControlChars('mailto:user@example.com'), 'mailto:user@example.com');
});

test('editor sanitizeLinkHref neutralizes control-char scheme bypasses', () => {
    for (const payload of PAYLOADS) {
        assert.equal(sanitizeLinkHref(payload), '#', `rejected: ${JSON.stringify(payload)}`);
    }
    // Safe schemes and relative links keep working.
    assert.equal(sanitizeLinkHref('https://example.com/docs'), 'https://example.com/docs');
    assert.equal(sanitizeLinkHref('/docs/page'), '/docs/page');
});

test('import sanitizeMarks drops control-char bypass link marks', () => {
    const marks = PAYLOADS.map((value) => ({ start: 0, end: 4, key: 'link', value }));
    const out = sanitizeMarks(marks);
    assert.equal(out.length, 0, 'every bypass payload must be dropped from imported documents');
});

test('wrapSelectionInLink refuses control-char bypasses before touching the DOM', () => {
    const inserted = [];
    const range = {
        insertNode(node) { inserted.push(node); },
        setStartAfter() {},
        collapse() {},
    };
    const selection = {
        rangeCount: 1,
        getRangeAt() { return range; },
        toString() { return ''; },
        removeAllRanges() {},
        addRange() {},
    };
    window.getSelection = () => selection;

    // Sanity check: the harness reaches the DOM write for an allowed URL.
    assert.equal(wrapSelectionInLink('https://example.com/ok', 'ok'), true);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].getAttribute('href'), 'https://example.com/ok');

    for (const payload of PAYLOADS) {
        assert.equal(wrapSelectionInLink(payload), false, `rejected: ${JSON.stringify(payload)}`);
    }
    assert.equal(inserted.length, 1, 'no anchor was created for any bypass payload');
});
