/**
 * Guard for the settings help tooltip portal. Scalar/string assertions only --
 * no happy-dom construction or DOM deep-diff.
 *
 * The help bubble used position:absolute inside `.settings-main`, which clips
 * paint (`overflow-y: auto` + `contain: layout paint` on mobile); at the top
 * viewport edge its text was unreadable. Opt-in triggers now render through
 * the shared accessible tooltip system, whose bubble is a position:fixed
 * element portaled to <body> and clamped into the viewport.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const css = read('src/css/features/settings.css');
const tipCss = read('src/css/components/tooltips.css');
const entry = read('src/js/entry-settings.js');
const tooltipJs = read('src/js/ui/tooltip.js');

/** Declaration body of the first `{ ... }` block after an exact selector. */
function ruleBody(source, selector) {
  const at = source.indexOf(selector);
  assert.notEqual(at, -1, `${selector} not found`);
  const open = source.indexOf('{', at + selector.length);
  assert.notEqual(open, -1, `no declaration block for ${selector}`);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail(`unbalanced block for ${selector}`);
}

test('opted-in help triggers suppress the clipped pseudo bubble', () => {
  const body = ruleBody(css, '.setting-tooltip[data-tooltip-portal]:hover::after');
  assert.match(body, /content:\s*none\s*;/, 'pseudo bubble disabled for portal triggers');
  assert.match(
    css,
    /\.setting-tooltip\[data-tooltip-portal\]:focus-visible::after/,
    'keyboard path suppressed too',
  );
});

test('the portaled tooltip surface is fixed and viewport-capped', () => {
  const body = ruleBody(tipCss, '\n.pcx-tooltip');
  assert.match(body, /position:\s*fixed\s*;/, 'portal bubble is viewport-fixed');
  assert.match(body, /max-width:\s*min\(280px,\s*calc\(100vw\s*-\s*16px\)\)/, 'viewport cap kept');
});

test('settings entry wires the help badge through the portal system', () => {
  assert.match(entry, /registerTooltip\s*\(/, 'uses the shared tooltip system');
  assert.match(entry, /\.setting-tooltip\[title\]/, 'targets the help badge');
  assert.match(entry, /data-tooltip-portal/, 'marks trigger so CSS hides the old bubble');
  assert.match(tooltipJs, /document\.body\.appendChild\(tooltip\)/, 'bubble is portaled to body');
});
