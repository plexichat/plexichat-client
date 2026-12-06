// Scalar/attribute regression: the global search is exposed as a named search
// landmark so screen-reader users can jump to it via landmark navigation.
// Reads raw HTML text only — no DOM construction, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
function attr(tag, name) {
    const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
    return m ? m[1] : null;
}
function openTag(html, cls) {
    return [...html.matchAll(/<label\b[^>]*>/gi)]
        .map((m) => m[0])
        .find((tag) => (attr(tag, 'class') || '').split(/\s+/).includes(cls)) || null;
}

const CASES = [
    ['src/suite.html', 'suite-topbar-search', 'suite-global-search'],
    ['src/app.html', 'plexisuite-search', 'plexisuite-search'],
];

for (const [file, cls, inputId] of CASES) {
    test(`${file}: global search container is a named search landmark`, () => {
        const html = read(file);
        const container = openTag(html, cls);
        assert.ok(container, `${file}: missing <label.${cls}> search container`);
        assert.equal(attr(container, 'role'), 'search',
            `${file}: global search must expose role="search" for landmark navigation`);
        const name = (attr(container, 'aria-label') || '').trim();
        assert.ok(name.length > 0, `${file}: search landmark must have an accessible name`);
        const start = html.indexOf(container);
        const close = html.indexOf('</label>', start);
        assert.ok(close > start, `${file}: search container must be closed`);
        assert.match(html.slice(start, close), new RegExp(`id="${inputId}"`),
            `${file}: landmark must wrap the concrete global search input`);
        assert.equal((html.match(/\brole="search"/gi) || []).length, 1,
            `${file}: exactly one search landmark per page`);
    });
}
