import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shellCss = readFileSync(new URL('../../src/css/layout/suite-shell.css', import.meta.url), 'utf8');

test('shell chrome exposes a visible keyboard focus ring', () => {
    assert.match(shellCss, /Keyboard focus visibility/);
    assert.match(shellCss, /\.suite-rail-item:focus-visible/);
    assert.match(shellCss, /\.suite-ribbon-btn:focus-visible/);
    assert.match(shellCss, /\.suite-palette-item:focus-visible/);
    assert.match(shellCss, /outline: var\(--suite-focus-ring-size/);
    // Suite-specific tokens live with the suite chrome so the stylesheet is
    // self-contained and cannot drift from the rules that consume them.
    assert.match(shellCss, /--suite-focus-ring-size:\s*2px/);
});

test('reduced-motion users get no shell transitions or shimmer', () => {
    assert.match(shellCss, /@media \(prefers-reduced-motion: reduce\)/);
    const start = shellCss.indexOf('@media (prefers-reduced-motion: reduce)');
    const block = shellCss.slice(start);
    assert.match(block, /transition: none !important/);
    assert.match(block, /animation: none !important/);
    assert.match(block, /\.skeleton/);
});
