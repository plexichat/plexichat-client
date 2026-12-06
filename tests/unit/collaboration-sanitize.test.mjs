import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// collaboration.js touches DOMParser/document only inside sanitizeHtml, so
// install a DOM before importing (same pattern as local-viewer.dom.test.mjs).
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { sanitizeHtml, isSafeUrl } = await import('../../src/js/plexiscribe/collaboration.js');

// M1 regression: collaborator HTML is stored and rendered for other users, so
// a scriptable href must be neutralized (attribute removed), never passed
// through. Safe http(s)/relative links must keep working.

test('isSafeUrl allows only http(s) and safe relative URLs', () => {
    assert.equal(isSafeUrl('https://example.com/docs'), true);
    assert.equal(isSafeUrl('http://example.com'), true);
    assert.equal(isSafeUrl('HTTPS://EXAMPLE.COM'), true);
    assert.equal(isSafeUrl('/docs/page'), true);
    assert.equal(isSafeUrl('#section'), true);
    assert.equal(isSafeUrl(''), true);
});

test('isSafeUrl blocks scriptable and non-http schemes', () => {
    for (const bad of [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        '  javascript:alert(1)  ',
        'java\tscript:alert(1)',
        'java\nscript:alert(1)',
        'data:text/html,<svg onload=alert(1)>',
        'DATA:text/html,hi',
        'vbscript:msgbox(1)',
        'blob:https://example.com/u',
        'file:///etc/passwd',
        'mailto:user@example.com',
        '//evil.com/x',
        'example.com/evil',
    ]) {
        assert.equal(isSafeUrl(bad), false, 'blocked: ' + JSON.stringify(bad));
    }
});

test('sanitizeHtml strips javascript:/case/whitespace hrefs', () => {
    for (const href of [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        '  javascript:alert(1)',
        'java\tscript:alert(1)',
    ]) {
        const out = sanitizeHtml('<p><a href="' + href + '">click</a></p>');
        assert.ok(!/href/i.test(out), 'href removed for ' + JSON.stringify(href) + ', got: ' + out);
        assert.ok(!/javascript/i.test(out), 'no scriptable residue, got: ' + out);
        assert.ok(out.includes('click'), 'link text kept, got: ' + out);
    }
});

test('sanitizeHtml strips entity-encoded javascript: hrefs', () => {
    // DOMParser decodes the entity before getAttribute(); the sanitizer must
    // still see a javascript: scheme and strip it.
    const out = sanitizeHtml('<p><a href="&#x6A;avascript:alert(1)">click</a></p>');
    assert.ok(!/href/i.test(out), 'encoded href removed, got: ' + out);
    assert.ok(!/javascript/i.test(out), 'no scriptable residue, got: ' + out);
});

test('sanitizeHtml strips data:/vbscript:/blob:/file: hrefs', () => {
    for (const href of [
        'data:text/html,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'blob:https://example.com/u',
        'file:///etc/passwd',
    ]) {
        const out = sanitizeHtml('<p><a href="' + href + '">click</a></p>');
        assert.ok(!/href/i.test(out), 'href removed for ' + href + ', got: ' + out);
    }
});

test('sanitizeHtml keeps https:// and /relative hrefs', () => {
    let out = sanitizeHtml('<p><a href="https://example.com/docs">docs</a></p>');
    assert.ok(out.includes('href="https://example.com/docs"'), 'https kept, got: ' + out);
    out = sanitizeHtml('<p><a href="/docs/page">docs</a></p>');
    assert.ok(out.includes('href="/docs/page"'), 'root-relative kept, got: ' + out);
    out = sanitizeHtml('<p><a href="#section">sec</a></p>');
    assert.ok(out.includes('href="#section"'), 'anchor kept, got: ' + out);
});

test('sanitizeHtml removes img with scriptable src, keeps https img', () => {
    let out = sanitizeHtml('<p><img src="javascript:alert(1)"></p>');
    assert.ok(!/<img/i.test(out), 'evil img removed, got: ' + out);
    out = sanitizeHtml('<p><img src="https://x/y.png" alt="a"></p>');
    assert.ok(out.includes('https://x/y.png'), 'safe img kept, got: ' + out);
});

test('sanitizeHtml still strips event handlers while keeping safe href', () => {
    const out = sanitizeHtml('<p><a href="https://example.com" onclick="evil()">x</a></p>');
    assert.ok(!/onclick/i.test(out), 'handler stripped, got: ' + out);
    assert.ok(out.includes('href="https://example.com"'), 'safe href kept, got: ' + out);
});
