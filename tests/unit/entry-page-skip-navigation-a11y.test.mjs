// Page-level navigation a11y for the HTML entry pages that previously had no
// skip link at all. Attribute/scalar checks on raw HTML text only: no DOM
// construction and no node deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../../src/${name}`, import.meta.url), 'utf8');

const PAGES = [
    'error.html',
    'forgot-password.html',
    'index.html',
    'oauth-callback.html',
    'register.html',
    'reset-password.html',
];

const FOCUS = /<(a|button|input|select|textarea)\b[^>]*>/gi;

function attr(tag, name) {
    const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
    return m ? m[1] : null;
}

function firstTabbable(bodyHtml) {
    for (const m of bodyHtml.matchAll(FOCUS)) {
        const tag = m[0];
        if (/^<input\b/i.test(tag) && /type="hidden"/i.test(tag)) continue;
        if (/\bhidden\b|\bdisabled\b/i.test(tag)) continue;
        return tag;
    }
    return null;
}

for (const file of PAGES) {
    test(`${file}: skip link is first tabbable and targets the main landmark`, () => {
        const html = read(file);
        const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
        assert.ok(bodyMatch, `${file} must have a <body>`);

        const skipLinks = [...html.matchAll(FOCUS)]
            .map((m) => m[0])
            .filter((tag) => /^<a\b/i.test(tag) && /\bskip-link\b/.test(attr(tag, 'class') || ''));
        assert.equal(skipLinks.length, 1, `${file} must expose exactly one .skip-link`);
        assert.equal(attr(skipLinks[0], 'href'), '#main',
            `${file} skip link must target #main`);
        assert.equal(firstTabbable(bodyMatch[1]), skipLinks[0],
            `${file} skip link must be the first tabbable element in DOM order`);

        const mains = [...html.matchAll(/<(?:main|div)\b[^>]*\bid="main"[^>]*>/gi)].map((m) => m[0]);
        assert.equal(mains.length, 1, `${file} must have exactly one #main region`);
        assert.equal(attr(mains[0], 'role'), 'main',
            `${file} #main must carry role=main`);
        assert.equal(attr(mains[0], 'tabindex'), '-1',
            `${file} #main must be programmatically focusable`);

        // The shared .skip-link rule hides the link off-screen and reveals it on
        // focus; assert only the scalar presence of that rule in the stylesheet.
        const css = read('css/base/reset.css');
        assert.match(css, /\.skip-link:focus(?:-visible)?\s*\{/i,
            `.skip-link must reveal on focus`);
    });

    test(`${file}: html lang is set and the first heading is h1`, () => {
        const html = read(file);
        const htmlTag = html.match(/<html\b[^>]*>/i);
        assert.ok(htmlTag, `${file} must have an <html> tag`);
        assert.ok((attr(htmlTag[0], 'lang') || '').trim().length > 0,
            `${file} must set <html lang>`);

        const headings = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)];
        assert.ok(headings.length > 0, `${file} must have a heading`);
        assert.equal(headings[0][1], '1', `${file} first heading must be h1`);
    });
}
