import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Attribute-only landmark audit of the PlexiSuite shell. The page exposes more
// than one <nav> and more than one <header>; when a landmark type is repeated,
// every instance needs an accessible name so screen-reader landmark lists stay
// distinguishable. No DOM is constructed and no nodes are deep-diffed.
const HTML_PATH = new URL('../../src/suite.html', import.meta.url);
const HTML = readFileSync(HTML_PATH, 'utf8');

function openTags(name) {
    return [...HTML.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
}

function attribute(tag, name) {
    const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
    return match ? match[1] : null;
}

function hasId(id) {
    return new RegExp(`\\bid="${id}"`, 'i').test(HTML);
}

test('suite.html: exactly one main landmark', () => {
    assert.equal(openTags('main').length, 1, 'expected a single <main> element');
    assert.equal((HTML.match(/role="main"/gi) || []).length, 0,
        'no element should carry a second, role-based main landmark');
});

test('suite.html: skip link targets a real element', () => {
    const skipLinks = openTags('a').filter((tag) => /\bskip-link\b/.test(attribute(tag, 'class') || ''));
    assert.equal(skipLinks.length, 1, 'expected exactly one skip link');
    const href = attribute(skipLinks[0], 'href') || '';
    assert.equal(href.startsWith('#'), true, 'skip link must be a same-document fragment link');
    assert.equal(hasId(href.slice(1)), true,
        `skip link target "${href}" must resolve to an element id in the page`);
});

test('suite.html: duplicated nav landmarks are all named', () => {
    const navs = openTags('nav');
    assert.equal(navs.length, 2, 'expected the suite rail nav and the breadcrumb nav');
    for (const nav of navs) {
        const label = attribute(nav, 'aria-label');
        assert.ok(label && label.trim().length > 0, `every <nav> needs aria-label: ${nav}`);
    }
});

test('suite.html: duplicated header landmarks are all named', () => {
    const headers = openTags('header');
    assert.equal(headers.length, 2, 'expected the top bar and the launcher header');
    for (const header of headers) {
        const label = attribute(header, 'aria-label');
        assert.ok(label && label.trim().length > 0, `every <header> needs aria-label: ${header}`);
    }
});
