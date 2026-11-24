import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

// Landmark / skip-link audit of the PlexiSuite page: it has a long navigation
// preamble (app rail + nav buttons + command ribbon) but no keyboard shortcut
// past it. Assertions are scalar/boolean only - no DOM deep-diffs.
const HTML_PATH = process.env.SUITE_HTML_PATH
    ? new URL(process.env.SUITE_HTML_PATH, import.meta.url)
    : new URL('../../src/suite.html', import.meta.url);
const HTML = readFileSync(HTML_PATH, 'utf8');

const bodyMatch = HTML.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
assert.ok(bodyMatch, 'suite.html must have a <body>');
const body = new Window().document.body;
body.innerHTML = bodyMatch[1];

const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

function isHidden(el) {
    return !!el.closest('[hidden], [aria-hidden="true"], .hidden');
}

function tabbables() {
    return [...body.querySelectorAll(FOCUSABLE)].filter((el) => !isHidden(el));
}

function isSkipLink(el) {
    return el.tagName === 'A'
        && /^#/.test(el.getAttribute('href') || '')
        && /skip/i.test(el.textContent || '');
}

test('suite.html: skip link is the first tabbable element in the page', () => {
    const first = tabbables()[0];
    assert.ok(first, 'page must have at least one focusable element');
    assert.equal(isSkipLink(first), true,
        `first tabbable must be a skip link, got <${first.tagName.toLowerCase()}> with text "${(first.textContent || '').trim()}"`);
});

test('suite.html: skip target is a focusable main landmark', () => {
    const first = tabbables()[0];
    const href = (first && first.getAttribute('href')) || '';
    const main = body.querySelector('main, [role="main"]');
    const target = href.startsWith('#') ? body.querySelector(`[id="${href.slice(1)}"]`) : null;

    assert.ok(main, 'page must expose a <main> or role="main" landmark');
    assert.equal(target === main, true, 'skip link href must point at the main landmark');
    assert.equal(main.getAttribute('tabindex'), '-1',
        'main landmark must be programmatically focusable so the skip link moves focus');
});
