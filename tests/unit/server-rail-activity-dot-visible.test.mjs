// Regression: the server rail's unread/activity indicator is invisible.
//
// renderServerList() (and updateUnreadUI() for Home DMs) append a
// <div class="activity-dot"> to a server icon when that server has unread
// traffic. No CSS rule ever styled `.activity-dot`, so the element rendered as
// an empty, zero-size block inside the flex-centered icon: users had no visual
// cue about which server had new messages.
//
// Assertions are scalar/boolean facts about the stylesheet text only - no
// happy-dom DOM deep-diff, which OOMs under the capped node test runner.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sidebarCss = readFileSync(
  new URL('../../src/css/layout/sidebar.css', import.meta.url),
  'utf8',
);

function ruleBlock(selector) {
  const start = sidebarCss.indexOf(selector);
  assert.equal(start !== -1, true, `expected a ${selector} rule in sidebar.css`);
  const open = sidebarCss.indexOf('{', start);
  const close = sidebarCss.indexOf('}', open);
  assert.equal(open !== -1 && close > open, true, `expected ${selector} to be a rule block`);
  return sidebarCss.slice(open + 1, close);
}

test('the server-rail activity dot is actually styled', () => {
  const block = ruleBlock('.activity-dot');
  assert.equal(/\bwidth:\s*\d+px/.test(block), true, 'dot has a nonzero width');
  assert.equal(/\bheight:\s*\d+px/.test(block), true, 'dot has a nonzero height');
  assert.equal(/background:\s*var\(--accent\)/.test(block), true,
    'dot uses the same accent token as the channel unread badge');
  assert.equal(/border-radius:\s*var\(--radius-full\)/.test(block), true, 'dot is round');
});

test('the dot is positioned on the server icon, not in the flex flow', () => {
  const block = ruleBlock('.activity-dot');
  assert.equal(/position:\s*absolute/.test(block), true, 'dot is taken out of flow');
  assert.equal(/pointer-events:\s*none/.test(block), true, 'dot never eats icon clicks');

  // An absolutely positioned dot needs a positioned ancestor or it anchors to
  // the page. The active/activity server item must establish that context.
  const itemBlock = ruleBlock('.server-item.has-activity');
  assert.equal(/position:\s*relative/.test(itemBlock), true,
    'server item is the dot positioning context');
});
