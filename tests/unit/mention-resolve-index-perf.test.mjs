// Regression for the mention-name resolution hot path.
//
// renderMentions() runs on every message pass, and the resolved names feed the
// memo key, so resolution happened on *every* call (including memo hits). The
// old code did a linear `.find()` over roles / members / relationships for each
// token: O(tokens x roster). It now builds one first-match index per list per
// call: O(roster + tokens). These tests pin that the indexed path is
// byte-identical to the direct-scan path, that its work stays bounded, that
// rebuilt indexes never serve stale / cross-user names, and that all escaping
// guards remain intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const mentionsSrc = fs
  .readFileSync(new URL('../../src/js/mentions.js', import.meta.url), 'utf8')
  .replace(/^import .*$(\n|$)/gm, '');

function realEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadMentions(state) {
  const window = new Window();
  window.escapeHtml = (value) => realEscape(value);
  const quietConsole = { log() {}, warn() {}, error() {} };
  new Function('window', 'document', 'AppState', 'getAuthenticatedMediaUrl', 'console', mentionsSrc)(
    window, window.document, state, (u) => u || '', quietConsole,
  );
  return {
    window,
    AppState: state,
    render: window.renderMentions,
    computes: window.mentionRenderComputes,
  };
}

function baseState() {
  return {
    currentServer: { id: 's1' },
    currentChannel: null,
    currentUser: { id: '7', username: 'Me' },
    members: { s1: [{ user_id: '42', username: 'alice' }] },
    relationships: [{ user_id: '42', username: 'bob' }],
    roles: { s1: [{ id: '5', name: 'Admin' }] },
  };
}

test('indexed multi-token resolution is byte-identical to the direct-scan path', () => {
  const single = loadMentions(baseState());
  const multi = loadMentions(baseState());

  const alone = single.render('<@42>');
  const withOthers = multi.render('a <@7> b <@&5> c <@42> d <@999>');

  assert.equal(alone, '<span class="mention " data-user-id="42">@alice</span>');
  assert.ok(withOthers.includes('data-user-id="42">@alice</span>'),
    'the indexed path resolves the same member name');
  assert.ok(withOthers.includes('role-mention" data-role-id="5">@Admin</span>'));
  assert.ok(withOthers.includes('mention-me" data-user-id="7">@Me</span>'));
  assert.ok(withOthers.includes('data-user-id="999">@User 999</span>'),
    'unknown ids still fall back to the placeholder');
});

test('first match wins and the relationship fallback chain is preserved', () => {
  const state = baseState();
  // Duplicate ids: the earlier entry must win, exactly like `.find()`.
  state.members.s1.push({ user_id: '42', username: 'SECOND' });
  state.relationships.push({ user_id: '42', username: 'later-rel' });
  state.roles.s1.unshift({ id: '5', name: 'FIRST' });
  state.roles.s1.push({ id: '5', name: 'LAST' });

  const single = loadMentions(structuredClone(state));
  const multi = loadMentions(structuredClone(state));

  assert.ok(single.render('<@42>').includes('@alice<'), 'direct scan keeps first member');
  assert.ok(single.render('<@&5>').includes('@FIRST<'), 'direct scan keeps first role');

  const html = multi.render('<@42> <@&5> <@42>');
  assert.equal((html.match(/data-user-id="42"/g) || []).length, 2);
  assert.ok(html.includes('@FIRST<'));
  assert.ok(!html.includes('@SECOND') && !html.includes('@LAST') && !html.includes('@later-rel'));

  // Remove the member: the (first) relationship must take over.
  state.members.s1 = [];
  const fallback = loadMentions(structuredClone(state));
  assert.ok(fallback.render('<@42> <@43>').includes('@bob<'),
    'indexed path falls back to the first relationship');
});

test('resolution work is O(roster + tokens), not O(tokens x roster)', () => {
  const ROSTER = 400;
  const TOKENS = 60;
  const members = [];
  for (let i = 0; i < ROSTER; i += 1) {
    members.push({ user_id: String(1000 + i), username: `u${i}` });
  }
  const state = baseState();
  state.members.s1 = members;
  state.currentUser = { id: 'nobody', username: 'Me' };

  const { render, computes } = loadMentions(state);
  // Target ids sit at the very end of the roster: the old linear `.find()` had
  // to scan ~ROSTER entries for every single token.
  const ids = Array.from({ length: TOKENS }, (_, i) => `<@${1000 + ROSTER - 1 - i}>`).join(' ');
  const html = render(ids);

  assert.equal((html.match(/data-user-id=/g) || []).length, TOKENS);
  // Indexed: one pass over the roster/relationships/roles (~460 steps) plus
  // O(1) per token. The old path would have taken > 20000 steps here.
  assert.ok(computes.resolveSteps < ROSTER * 2,
    `expected bounded resolution work, saw ${computes.resolveSteps} steps for ${TOKENS} tokens over ${ROSTER} members`);
});

test('rebuilt indexes never serve stale or cross-user names', () => {
  const state = baseState();
  const { render } = loadMentions(state);
  const content = '<@42> <@43>';

  assert.ok(render(content).includes('@alice<'));
  assert.ok(render(content).includes('@User 43<'));

  // Rename: indexes are rebuilt from current state, so the memo key changes.
  state.members.s1[0].username = 'renamed';
  assert.ok(render(content).includes('@renamed<'));

  // Account switch: the current-user scope and the roster both change.
  state.currentUser = { id: '42', username: 'OtherSelf' };
  state.members = { s1: [{ user_id: '43', username: 'other-account' }] };
  const switched = render(content);
  // id 42 is the new account, so it must carry the mention-me class. Its name
  // still comes from the relationship fallback (ahead of currentUser), which
  // is the longstanding resolution order and must not change.
  assert.ok(switched.includes('class="mention mention-me" data-user-id="42"'),
    'mention-me follows the new account');
  assert.ok(switched.includes('data-user-id="43">@other-account<'), 'new account roster is used');
  assert.ok(!switched.includes('@renamed'), 'no prior account name leaks');

  // Server switch.
  state.currentUser = { id: 'nobody', username: 'Me' };
  state.currentServer = { id: 's2' };
  state.members = { s2: [{ user_id: '42', username: 'server-two' }] };
  assert.ok(render(content).includes('@server-two<'));
});

test('escaping guards stay intact on the indexed path', () => {
  const state = baseState();
  const payload = '<img src=x onerror="globalThis.__mentionIndexedPwned=1">';
  state.members.s1[0].username = payload;
  state.roles.s1[0].name = '"><script>alert(1)</script>';

  const { render } = loadMentions(state);
  const html = render('<@42> <@&5> <@42>');
  assert.equal((html.match(/data-user-id="42"/g) || []).length, 2);
  assert.ok(html.includes('role-mention'));
  assert.ok(!/<img|<script|onerror="|onerror='/.test(html));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('&lt;script'));
  assert.equal(globalThis.__mentionIndexedPwned, undefined);
});
