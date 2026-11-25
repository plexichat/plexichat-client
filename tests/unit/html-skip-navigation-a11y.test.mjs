// Attribute/scalar regression for skip-navigation links on the shell pages.
// Reads raw HTML/CSS text only: no DOM construction, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const PAGES = [
    ['app.html', 'main-content'],
    ['suite.html', 'suite-main'],
    ['settings.html', 'settings-main'],
];
const FOCUS = /<(a|button|input|select|textarea)\b[^>]*>/gi;

function attr(tag, name) {
    const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
    return m ? m[1] : null;
}
function body(html) {
    const m = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    assert.ok(m, 'page must have a <body>');
    return m[1];
}
function skipLinks(html) {
    return [...html.matchAll(FOCUS)]
        .map((m) => m[0])
        .filter((tag) => /^<a\b/i.test(tag) && /\bskip-link\b/.test(attr(tag, 'class') || ''));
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

for (const [file, id] of PAGES) {
    test(`${file}: skip link is first tabbable and targets a focusable main`, () => {
        const html = read(`src/${file}`);
        const links = skipLinks(html);
        assert.equal(links.length, 1, `${file} must expose exactly one .skip-link`);
        const href = attr(links[0], 'href') || '';
        assert.equal(href, `#${id}`, `${file} skip link must target #${id}`);
        assert.equal(firstTabbable(body(html)), links[0],
            `${file} skip link must be the first tabbable element in DOM order`);
        const mains = [...html.matchAll(/<main\b[^>]*>/gi)].map((m) => m[0]);
        const target = mains.find((tag) => attr(tag, 'id') === id);
        assert.ok(target, `${file} skip target must be a <main> landmark`);
        assert.equal(attr(target, 'tabindex'), '-1',
            `${file} main must be programmatically focusable`);
    });
}

test('skip-link CSS hides off-screen until focus, then reveals with an outline', () => {
    const css = read('src/css/base/reset.css');
    const base = css.match(/\.skip-link\s*\{([^}]*)\}/i);
    const focusRule = css.match(/\.skip-link:focus(?:-visible)?\s*\{([^}]*)\}/i);
    assert.ok(base, 'reset.css must define .skip-link');
    assert.ok(focusRule, 'reset.css must define a focus reveal for .skip-link');
    assert.doesNotMatch(base[1], /display\s*:\s*none|visibility\s*:\s*hidden/i);
    assert.match(base[1], /transform\s*:\s*translateY\(-\d/i);
    assert.match(focusRule[1], /transform\s*:\s*translateY\(0/i);
    assert.match(focusRule[1], /outline\s*:/i);
});
