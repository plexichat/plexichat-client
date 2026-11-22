// renderMentions() is called for every message on every presence / relationship
// / live-update pass, so the same tokens were detected, resolved, escaped and
// assembled over and over. These tests pin the bounded LRU memoization: same
// content + same state -> identical markup with fewer underlying computations,
// every relevant input in the key (no stale names after a change), every cache
// entry-capped, and all of the escaping / tag-form guards intact on hits and
// misses alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const mentionsSrc = fs
  .readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8')
  // The module's only imports are DOM/sanitizer helpers; supply them below so
  // the rest runs as the plain script the browser-global harness expects.
  .replace(/^import .*$(\n|$)/gm, '');

function defaultState() {
  return {
    currentServer: { id: 's1' },
    currentChannel: null,
    currentUser: { id: '7', username: 'Me' },
    members: { s1: [{ user_id: '42', username: 'alice' }] },
    relationships: [{ user_id: '42', username: 'bob' }],
    roles: { s1: [{ id: '5', name: 'Admin' }] },
  };
}

function realEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadMentions(state = defaultState()) {
  const window = new Window();
  const escapes = [];
  // Imports are stripped, so renderMentions resolves its escaper through this
  // window global; spying on it counts real escape calls.
  window.escapeHtml = (value) => {
    escapes.push(value);
    return realEscape(value);
  };
  const quietConsole = { log() {}, warn() {}, error() {} };
  new Function('window', 'document', 'AppState', 'getAuthenticatedMediaUrl', 'console', mentionsSrc)(
    window, window.document, state, (u) => u || '', quietConsole,
  );
  return {
    window,
    AppState: state,
    escapes,
    render: window.renderMentions,
    cap: window.MENTION_RENDER_CACHE_CAP,
    caches: window.mentionRenderCaches,
    computes: window.mentionRenderComputes,
  };
}

test('repeated renders return identical markup with fewer computations', () => {
  const { render, escapes, computes, caches } = loadMentions();
  const content = 'hi <@42> and <@&5> and <@7>';

  const first = render(content);
  assert.match(first, /data-user-id="42"/);
  assert.match(first, /role-mention/);
  assert.match(first, /mention-me/);
  const escapesAfterFirst = escapes.length;
  const detectsAfterFirst = computes.detects;
  assert.equal(computes.count, 1, 'render body ran once');
  assert.ok(escapesAfterFirst >= 3, 'each name was escaped on the miss');

  for (let i = 0; i < 25; i += 1) {
    assert.equal(render(content), first, 'memo hits are byte-identical');
  }
  assert.equal(computes.count, 1, 'no repeat render body');
  assert.equal(computes.detects, detectsAfterFirst, 'no repeat regex detection');
  assert.equal(escapes.length, escapesAfterFirst, 'no repeat escaping');
  assert.equal(caches.render.size, 1);
});

test('keys include all relevant inputs: no stale markup after a state change', () => {
  const { AppState, render } = loadMentions();

  assert.match(render('<@42>'), /@alice</);

  // Member rename.
  AppState.members.s1[0].username = 'ALICE2';
  assert.match(render('<@42>'), /@ALICE2</, 'member rename is reflected');

  // Member removed -> relationship fallback, then no data -> placeholder.
  AppState.members.s1 = [];
  assert.match(render('<@42>'), /@bob</, 'relationship fallback is reflected');
  AppState.relationships = [];
  assert.match(render('<@42>'), /@User 42</, 'placeholder is reflected');

  // Current user (also drives the mention-me class).
  AppState.currentUser = { id: '42', username: 'Self' };
  const mine = render('<@42>');
  assert.match(mine, /@Self</);
  assert.match(mine, /mention-me/, 'mention-me follows the current user id');

  // Server switch changes the member/role scope.
  AppState.currentUser = { id: 'me', username: 'Me' };
  AppState.currentServer = { id: 's2' };
  AppState.members = { s2: [{ user_id: '42', username: 'other' }] };
  assert.match(render('<@42>'), /@other</, 'server switch is reflected');

  // Role rename.
  AppState.currentServer = { id: 's1' };
  AppState.roles = { s1: [{ id: '5', name: 'Admin' }] };
  assert.match(render('<@&5>'), /@Admin</);
  AppState.roles.s1[0].name = 'Owner';
  assert.match(render('<@&5>'), /@Owner</, 'role rename is reflected');
});

test('caches are entry-capped and evict least-recently-used entries', () => {
  const { render, cap, caches, computes } = loadMentions();
  assert.ok(cap > 0, 'positive numeric cap');

  for (let i = 0; i < cap + 5; i += 1) {
    render(`<@${1000 + i}>`);
  }
  assert.equal(caches.render.size, cap, 'render cache cap enforced');
  assert.equal(caches.detect.size, cap, 'detect cache cap enforced');
  assert.equal(caches.escape.size, cap, 'escape cache cap enforced');

  // The oldest render entry was evicted; the newest is still a memo hit.
  const beforeEvicted = computes.count;
  render('<@1000>');
  assert.equal(computes.count, beforeEvicted + 1, 'oldest entry recomputed');
  const beforeHit = computes.count;
  render(`<@${1000 + cap + 4}>`);
  assert.equal(computes.count, beforeHit, 'newest entry is still a hit');
});

test('escaping and both tag forms stay safe on misses and memo hits', () => {
  const { AppState, render } = loadMentions();
  const payload = '<img src=x onerror="globalThis.__mentionPwned=1">';
  AppState.members.s1[0].username = payload;
  AppState.roles.s1[0].name = '"><script>alert(1)</script>';

  // Raw <...> and escaped &lt;...&gt; forms both render a span, never markup.
  const userHtml = render('<@42> &lt;@42&gt;');
  assert.equal((userHtml.match(/data-user-id="42"/g) || []).length, 2);
  assert.doesNotMatch(userHtml, /<img|<script|onerror="|onerror='/);
  assert.match(userHtml, /&lt;img/);

  const roleHtml = render('<@&5>');
  assert.match(roleHtml, /role-mention/);
  assert.doesNotMatch(roleHtml, /<script/);
  assert.match(roleHtml, /&lt;script/);

  // The escaped values stay escaped when served from the memo.
  assert.equal(render('<@42> &lt;@42&gt;'), userHtml);
  assert.equal(render('<@&5>'), roleHtml);
  assert.equal(globalThis.__mentionPwned, undefined);
});

test('falsy and mention-free content is returned untouched without work', () => {
  const { render, computes } = loadMentions();
  assert.equal(render(''), '');
  assert.equal(render(null), null);
  assert.equal(render(undefined), undefined);
  assert.equal(render('no mentions here'), 'no mentions here');
  assert.equal(computes.count, 0, 'no render body for content without mentions');
});
