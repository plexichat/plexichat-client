// Regression: PlexiScript's "Toggle terminal" button reveals a custom
// collapsible region (not a native <details>). Its state lived only in the
// region's .hidden class, so assistive tech announced a static button.
// Scalar/attribute assertions only: mock setAttribute objects, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTerminalExpanded } from '../../src/js/plexiscript/terminal-expanded-aria.js';
import { createRunPanel } from '../../src/js/plexiscript/runpanel.js';

function mockEl(hidden = false) {
  const classes = new Set(hidden ? ['hidden'] : []);
  return {
    attrs: {},
    classList: {
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
    setAttribute(name, value) { this.attrs[name] = String(value); },
  };
}

function panelCtx(terminal, trigger) {
  const els = { 'ps-terminal': terminal, 'ps-terminal-toggle': trigger };
  return { MODAL_ID: 'ps', state: {}, $(id) { return els[id] || null; } };
}

test('setTerminalExpanded writes the exact expanded state and controls id', () => {
  const b = { attrs: {}, setAttribute(n, v) { this.attrs[n] = String(v); } };
  assert.equal(setTerminalExpanded(b, true, 'ps-terminal'), 'true');
  assert.equal(b.attrs['aria-expanded'], 'true');
  assert.equal(b.attrs['aria-controls'], 'ps-terminal');
  assert.equal(setTerminalExpanded(b, false, 'ps-terminal'), 'false');
  assert.equal(b.attrs['aria-expanded'], 'false');
  assert.equal(b.attrs['aria-controls'], 'ps-terminal');
});

test('setTerminalExpanded tolerates a missing trigger', () => {
  assert.equal(setTerminalExpanded(null, true, 'ps-terminal'), 'true');
  assert.equal(setTerminalExpanded(undefined, false), 'false');
});

test('toggleTerminal paints region visibility and trigger state together', () => {
  const terminal = mockEl(true);
  const trigger = mockEl();
  const panel = createRunPanel(panelCtx(terminal, trigger));
  panel.toggleTerminal();
  assert.equal(trigger.attrs['aria-expanded'], 'true');
  assert.equal(trigger.attrs['aria-controls'], 'ps-terminal');
  assert.equal(terminal.classList.contains('hidden'), false);
  panel.toggleTerminal();
  assert.equal(trigger.attrs['aria-expanded'], 'false');
  assert.equal(terminal.classList.contains('hidden'), true);
});

test('initial toolbar markup declares the collapsed disclosure state', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript/toolbar.js', import.meta.url), 'utf8');
  assert.equal(src.includes('aria-label="Toggle terminal" aria-controls="\' + MODAL_ID + \'-terminal" aria-expanded="false"'), true);
});

test('every terminal reveal path paints through the shared disclosure path', () => {
  const runpanel = readFileSync(new URL('../../src/js/plexiscript/runpanel.js', import.meta.url), 'utf8');
  const debug = readFileSync(new URL('../../src/js/plexiscript/debug-panel.js', import.meta.url), 'utf8');
  assert.equal(runpanel.includes('setTerminalExpanded($(MODAL_ID + "-terminal-toggle"), open, MODAL_ID + "-terminal");'), true);
  assert.equal(runpanel.includes('function syncTerminalDisclosure(open) {'), true);
  assert.equal(runpanel.includes('syncTerminalDisclosure(term.classList.contains("hidden"));'), true);
  assert.equal(runpanel.includes('syncTerminalDisclosure(true);'), true);
  assert.equal(runpanel.includes('    syncTerminalDisclosure,\n'), true);
  assert.equal(debug.includes('  function syncTerminalDisclosure(...a) { return ctx.syncTerminalDisclosure(...a); }'), true);
  assert.equal(debug.includes('syncTerminalDisclosure(true);'), true);
});
