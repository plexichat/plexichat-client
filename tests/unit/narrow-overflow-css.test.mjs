/**
 * Narrow-viewport horizontal-overflow guards (WCAG 1.4.10 reflow).
 *
 * Two fixed-size flex children used to widen their row past the viewport at
 * the 320px CSS width produced by 400% zoom, with no way to scroll to the
 * clipped tail:
 *
 *   - `.voice-video.screen-share` is a 320px tile inside a container anchored
 *     `right: 20px`. Without a viewport-relative cap it hung 20px off the left
 *     edge of a 320px viewport.
 *   - `.reply-author` is a `white-space: nowrap` flex child of the reply row.
 *     A long user-supplied display name pinned the row to its min-content
 *     width instead of ellipsizing.
 *
 * These tests read the stylesheets directly — string/scalar assertions only,
 * no DOM or layout engine — so a future "small cleanup" cannot quietly drop
 * either cap.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const USER_PANEL_CSS = readFileSync(
  new URL('../../src/css/layout/user-panel.css', import.meta.url),
  'utf8',
);
const RESPONSIVE_CSS = readFileSync(
  new URL('../../src/css/utilities/responsive.css', import.meta.url),
  'utf8',
);

/** Parse rules into `{ selector, body, atRules }`, tracking @media context. */
function rulesWithContext(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let prelude = '';
  let i = 0;
  while (i < plain.length) {
    const ch = plain[i];
    if (ch === ';') {
      prelude = '';
      i += 1;
      continue;
    }
    if (ch === '}') {
      stack.pop();
      prelude = '';
      i += 1;
      continue;
    }
    if (ch !== '{') {
      prelude += ch;
      i += 1;
      continue;
    }
    const selector = prelude.trim();
    prelude = '';
    if (selector.startsWith('@')) {
      stack.push(selector);
      i += 1;
      continue;
    }
    let depth = 0;
    let close = i;
    for (; close < plain.length; close += 1) {
      if (plain[close] === '{') depth += 1;
      else if (plain[close] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    rules.push({ selector, body: plain.slice(i + 1, close), atRules: [...stack] });
    i = close + 1;
  }
  return rules;
}

const userPanelRules = rulesWithContext(USER_PANEL_CSS);
const responsiveRules = rulesWithContext(RESPONSIVE_CSS);

test('voice video tiles are capped to the viewport so screen share cannot hang off-screen', () => {
  const base = userPanelRules.find((rule) => rule.selector === '.voice-video');
  assert.ok(base, 'missing base .voice-video rule');

  const screenShare = userPanelRules.find((rule) => rule.selector === '.voice-video.screen-share');
  assert.ok(screenShare, 'missing .voice-video.screen-share rule');
  assert.match(screenShare.body, /width:\s*320px\b/, 'keep the desktop screen-share size');

  assert.match(
    base.body,
    /max-width:\s*calc\(\s*100vw\s*-/,
    'the shared .voice-video rule must cap tiles to the viewport minus the container anchor',
  );
});

test('reply author ellipsizes on narrow viewports instead of widening the row', () => {
  const narrow = responsiveRules.filter(
    (rule) => rule.selector === '.reply-author'
      && rule.atRules.some((at) => /width\s*<=\s*768px/.test(at)),
  );
  assert.ok(narrow.length > 0, 'expected a narrow-screen .reply-author rule in responsive.css');

  const body = narrow.map((rule) => rule.body).join('\n');
  assert.match(body, /min-width:\s*0\b/, 'the flex child must be allowed to shrink below min-content');
  assert.match(body, /overflow:\s*hidden\b/, 'the shrunken name must clip');
  assert.match(body, /text-overflow:\s*ellipsis\b/, 'the clipped name must end in an ellipsis');
  assert.doesNotMatch(body, /white-space:\s*normal\b/, 'the single-line name must stay on one line');
});
