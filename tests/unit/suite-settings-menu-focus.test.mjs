/**
 * Scalar source-level guards for the suite settings menu keyboard wiring.
 * The shell module auto-boots on import, so these checks read its source text
 * (no DOM deep-diff, no happy-dom Window) and verify the exact intent: hidden
 * menu links are filtered, focus enters the menu on open, returns on close,
 * and the Account row keeps its single roving controller and wrap.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shell = fs.readFileSync(path.resolve(here, '../../src/js/suite/shell.js'), 'utf8');
const roving = fs.readFileSync(path.resolve(here, '../../src/js/suite/shared/roving-tabindex.js'), 'utf8');

function body(name) {
    const start = shell.indexOf(`function ${name}()`);
    assert.ok(start >= 0, `${name} exists`);
    const end = shell.indexOf('\n}', start);
    assert.ok(end > start, `${name} terminator exists`);
    return shell.slice(start, end);
}

test('roving helper filters controls hidden by an ancestor', () => {
    assert.equal(roving.includes('item.parentElement'), true);
    assert.equal(roving.includes("parent.getAttribute?.('aria-hidden') === 'true'"), true);
    assert.equal(roving.includes("parent.classList?.contains('hidden')"), true);
});

test('account row keeps one roving controller that owns the settings trigger', () => {
    const wiring = body('wireRovingFocus');
    assert.equal(wiring.includes("row.contains(document.getElementById('suite-settings-menu'))"), true);
    assert.equal(wiring.includes('settingsRowRoving = roving'), true);
    assert.equal(wiring.includes("createRovingFocus(items, { orientation: 'horizontal' })"), true);
});

test('opening the settings menu focuses its first visible menuitem', () => {
    assert.equal(shell.includes("menu.querySelectorAll('[role=\"menuitem\"]')"), true);
    assert.equal(shell.includes('.filter(isNavigable)'), true);
    const menu = body('wireSettingsMenu');
    assert.equal(menu.includes('settingsMenuItems()[0]'), true);
    assert.equal(menu.includes('settingsRowRoving.focusAt(index)'), true);
    assert.equal(menu.includes('first.focus()'), true);
});

test('closing the settings menu restores the Tab stop and trigger focus', () => {
    const menu = body('wireSettingsMenu');
    assert.equal(menu.includes('menu.contains(document.activeElement)'), true);
    assert.equal(menu.includes('settingsRowRoving.setActive(index)'), true);
    assert.equal(menu.includes('if (restoreFocus || focusInside) button.focus()'), true);
});
