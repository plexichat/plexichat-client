// Regression: the whiteboard template picker opened a floating panel of 17
// template buttons with no keyboard support. Escape bubbled to the whiteboard's
// global handler and closed the entire board; closing the panel dropped focus
// to <body>; and every button was its own tab stop, so arrow keys did nothing.
// The picker is now an ARIA menu with one roving tab stop, Escape dismissal
// that restores focus to the trigger, and arrow/Home/End navigation. All
// assertions are scalar/boolean; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { resolveTemplateMenuKey } from '../../src/js/whiteboard/templates.js';

const SOURCE = readFileSync(
  new URL('../../src/js/whiteboard/templates.js', import.meta.url),
  'utf8',
);

test('Escape dismisses the template menu, restores focus, and stops propagation', () => {
  const r = resolveTemplateMenuKey('Escape', 17, 3);
  assert.equal(r.close, true);
  assert.equal(r.restoreFocus, true);
  assert.equal(r.stopPropagation, true, 'Escape must not close the whole whiteboard');
  assert.equal(r.preventDefault, true);
  // Dismissal still works when the (theoretically empty) menu has no items.
  assert.equal(resolveTemplateMenuKey('Escape', 0, 0).close, true);
});

test('arrows and Home/End rove across template menuitems with wraparound', () => {
  assert.equal(resolveTemplateMenuKey('ArrowDown', 17, 0).active, 1);
  assert.equal(resolveTemplateMenuKey('ArrowDown', 17, 16).active, 0, 'wraps to first');
  assert.equal(resolveTemplateMenuKey('ArrowUp', 17, 0).active, 16, 'wraps to last');
  assert.equal(resolveTemplateMenuKey('ArrowUp', 17, 5).active, 4);
  assert.equal(resolveTemplateMenuKey('Home', 17, 9).active, 0);
  assert.equal(resolveTemplateMenuKey('End', 17, 2).active, 16);
  assert.equal(resolveTemplateMenuKey('ArrowDown', 17, 0).preventDefault, true);
});

test('Enter and Space activate the focused template; Tab dismisses without focus steal', () => {
  const enter = resolveTemplateMenuKey('Enter', 17, 4);
  assert.equal(enter.activate, true);
  assert.equal(enter.preventDefault, true, 'suppress native click so activation fires once');
  assert.equal(resolveTemplateMenuKey(' ', 17, 4).activate, true);
  const tab = resolveTemplateMenuKey('Tab', 17, 4);
  assert.equal(tab.close, true);
  assert.equal(tab.restoreFocus, false, 'Tab keeps the user moving forward');
  assert.equal(tab.preventDefault, false);
});

test('unrelated keys and an empty menu are no-ops', () => {
  const other = resolveTemplateMenuKey('a', 17, 3);
  assert.equal(other.close, false);
  assert.equal(other.activate, false);
  assert.equal(other.active, 3);
  assert.equal(resolveTemplateMenuKey('ArrowDown', 0, 0).active, 0);
  assert.equal(resolveTemplateMenuKey('Enter', 0, 0).activate, false);
});

test('the picker is wired as an ARIA menu with a single roving tab stop', () => {
  assert.equal(SOURCE.includes('panel.setAttribute("role", "menu")'), true);
  assert.equal(SOURCE.includes('btn.setAttribute("role", "menuitem")'), true);
  assert.equal(SOURCE.includes('btn.tabIndex = index === 0 ? 0 : -1;'), true);
  assert.equal(SOURCE.includes('panel.addEventListener("keydown", onTemplatesKeydown)'), true);
  assert.equal(SOURCE.includes('templateButtons[0]?.focus()'), true, 'focus enters the menu on open');
});

test('Escape is handled in the panel and focus returns to the trigger on close', () => {
  assert.equal(SOURCE.includes('if (result.stopPropagation) e.stopPropagation();'), true);
  assert.equal(SOURCE.includes('closeTemplates(result.restoreFocus)'), true);
  assert.equal(SOURCE.includes('if (restoreFocus || focusInside)'), true);
  assert.equal(SOURCE.includes('trigger?.focus?.()'), true);
});
