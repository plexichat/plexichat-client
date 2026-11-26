import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shellCss = readFileSync(new URL('../../src/css/layout/suite-shell.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

test('tablet media query keeps the rail compact and lets the ribbon wrap', () => {
    assert.match(shellCss, /@media \(width >= 561px\) and \(width <= 1024px\)/);
    const start = shellCss.indexOf('@media (width >= 561px) and (width <= 1024px)');
    const block = shellCss.slice(start);
    assert.match(block, /\.suite-rail\s*\{[^}]*width: var\(--suite-rail-width-tablet/);
    assert.match(block, /\.suite-ribbon\s*\{[^}]*flex-wrap: wrap/);
    assert.match(block, /\.suite-topbar-search\s*\{[^}]*flex: 1 1 100%/);
});

test('tablet layout tokens are declared once in the design system', () => {
    assert.match(variablesCss, /--suite-rail-width-tablet:\s*56px/);
    assert.match(variablesCss, /--suite-ribbon-wrap-gap:\s*4px/);
});
