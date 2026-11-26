import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/layout/suite-shell.css', import.meta.url), 'utf8');

test('narrow breakpoint collapses the rail and exposes a toggle', () => {
    assert.match(css, /@media \(width <= 600px\)/);
    const start = css.indexOf('@media (width <= 600px)');
    const block = css.slice(start);
    assert.match(block, /\.suite-rail-toggle \{ display: inline-flex/);
    assert.match(block, /\.suite-frame\.suite-rail-collapsed \.suite-rail \{/);
    assert.match(block, /width: 0/);
});

test('narrow ribbon becomes a compact, scrollable icon bar', () => {
    const start = css.indexOf('@media (width <= 600px)');
    const block = css.slice(start);
    assert.match(block, /\.suite-ribbon-btn span \{ display: none; \}/);
    assert.match(block, /\.suite-ribbon-label \{ display: none; \}/);
    assert.match(block, /flex-wrap: nowrap/);
});
