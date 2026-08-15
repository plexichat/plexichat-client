import test from 'node:test';
import assert from 'node:assert/strict';

import { sanitizeLinkHref } from '../../src/js/plexiscribe/editor.js';

// Stored-XSS regression: a link mark in a PlexiScribe document must never
// render a clickable scriptable/data/file URL, otherwise a crafted document
// could execute same-origin JavaScript when another user clicks the link.

test('sanitizeLinkHref allows plain http/https URLs', () => {
    assert.equal(sanitizeLinkHref('https://example.com/docs'), 'https://example.com/docs');
    assert.equal(sanitizeLinkHref('http://example.com'), 'http://example.com');
});

test('sanitizeLinkHref allows mailto links', () => {
    assert.equal(sanitizeLinkHref('mailto:user@example.com'), 'mailto:user@example.com');
});

test('sanitizeLinkHref allows scheme-less relative paths and anchors', () => {
    assert.equal(sanitizeLinkHref('/docs/page'), '/docs/page');
    assert.equal(sanitizeLinkHref('#section'), '#section');
    assert.equal(sanitizeLinkHref('relative/path.html'), 'relative/path.html');
});

test('sanitizeLinkHref neutralizes javascript: URLs', () => {
    assert.equal(sanitizeLinkHref('javascript:alert(1)'), '#');
    assert.equal(sanitizeLinkHref('JAVASCRIPT:alert(1)'), '#');
    assert.equal(sanitizeLinkHref('  javascript:alert(1)  '), '#');
});

test('sanitizeLinkHref neutralizes other scriptable/data schemes', () => {
    assert.equal(sanitizeLinkHref('vbscript:msgbox(1)'), '#');
    assert.equal(sanitizeLinkHref('data:text/html,<script>alert(1)</script>'), '#');
    assert.equal(sanitizeLinkHref('file:///etc/passwd'), '#');
});

test('sanitizeLinkHref normalizes empty input to a safe anchor', () => {
    assert.equal(sanitizeLinkHref(''), '#');
    assert.equal(sanitizeLinkHref(null), '#');
    assert.equal(sanitizeLinkHref(undefined), '#');
    assert.equal(sanitizeLinkHref('   '), '#');
});
