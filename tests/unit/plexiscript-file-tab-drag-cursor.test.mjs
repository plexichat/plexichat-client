// Plexiscript file tabs are real draggable nodes (`tab.draggable = true`
// in project-files.js) and the drag handler toggles a `.dragging` class.
// Without a grab/grabbing cursor the tab gives no drag affordance at all —
// only the inner, clickable label advertised a pointer. This bounded CSS-text
// guard keeps that affordance from being dropped again, without building DOM.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = resolve(here, '../../src/css/features/plexiscript.css');
const css = readFileSync(cssPath, 'utf8');

function ruleFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'm'));
    assert.ok(match, `missing CSS rule: ${selector}`);
    return match[1];
}

test('draggable file tabs advertise a grab cursor', () => {
    assert.match(ruleFor('.plexiscript-file-tab'), /cursor:\s*grab\s*;/);
});

test('file tabs show grabbing while dragging', () => {
    assert.match(ruleFor('.plexiscript-file-tab.dragging'), /cursor:\s*grabbing\s*;/);
});

test('the drag affordance never falls back to move or none on file tabs', () => {
    assert.doesNotMatch(ruleFor('.plexiscript-file-tab'), /cursor:\s*(move|none)\s*;/);
});
