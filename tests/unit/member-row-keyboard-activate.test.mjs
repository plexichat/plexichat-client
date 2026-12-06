// A11y regression: the server member row was a focusable tab stop (Shift+F10
// / ContextMenu opened the actions menu) but had no keyboard activation for
// its primary action. Pointer users opened the profile with a click; keyboard
// and screen-reader users had no way to activate the row itself and had to
// navigate the actions menu instead. Enter / Space now run the same
// item.click() -> showMemberProfile path as a pointer click, and prevent the
// default Space scroll.
//
// Scalar/attribute assertions only (activation counter, defaultPrevented,
// role/tabindex strings) -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MEMBERS = readFileSync(new URL('../../src/js/members.js', import.meta.url), 'utf8');

test('member row keydown maps Enter and Space to the pointer activation path', () => {
  const start = MEMBERS.indexOf("item.addEventListener('keydown'");
  const end = MEMBERS.indexOf("item.addEventListener('click'", start);
  assert.ok(start >= 0 && end > start, 'member row keydown handler block is present');
  const block = MEMBERS.slice(start, end);
  assert.match(block, /e\.key === 'Enter'/, 'Enter is handled');
  assert.match(block, /e\.key === ' '/, 'Space is handled');
  assert.match(block, /preventDefault\(\)/, 'default (Space scroll) is prevented');
  assert.match(block, /item\.click\(\)/, 'activation reuses the pointer click path');
});

test('Enter and Space on a focused row open its profile through one stub path', async () => {
  const window = new Window({ url: 'https://plexichat.example' });
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;

  const sanitize = await import('../../src/js/ui/sanitize.js');
  window.escapeHtml = sanitize.escapeHtml;
  window.escapeAttribute = sanitize.escapeAttribute;
  globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
  globalThis.getAvatarColor = () => '#5865f2';
  globalThis.loadAvatarByUserId = () => {};
  window.hasPermission = () => false;
  window.showToast = () => {};
  globalThis.openModal = () => {};
  globalThis.renderMenuLoading = () => '<div class="loading">Loading roles...</div>';

  let profileFetchCalls = 0;
  globalThis.PlexiAPI = {
    getUser: async () => { profileFetchCalls += 1; return { error: true }; },
    getPresence: async () => ({ error: true }),
    getMyFeatures: async () => ({ error: true }),
  };

  globalThis.AppState = {
    currentServer: { id: 'srv1', owner_id: 'owner' },
    currentUser: { id: 'me' },
    members: {}, roles: {}, relationships: [],
  };
  window.AppState = globalThis.AppState;

  await import('../../src/js/ui/bounded-list.js');
  const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');
  globalThis.ContextMenu = ContextMenu;
  await import('../../src/js/members.js');

  document.body.innerHTML =
    '<div id="user-profile-modal" class="modal hidden"></div>' +
    '<div id="context-menu" class="context-menu hidden"><div class="context-menu-items"></div></div>';
  ContextMenu.init();

  const sidebar = document.createElement('div');
  sidebar.id = 'members-sidebar';
  sidebar.innerHTML =
    '<div class="members-header"><h3>Members</h3></div>' +
    '<div id="members-sidebar-subtitle"></div><div id="members-list"></div>';
  document.body.appendChild(sidebar);
  Object.defineProperty(sidebar, 'clientHeight', { value: 600, configurable: true });

  AppState.members.srv1 = [
    { user_id: 'u-1', username: 'Ada', roles: [], presence: { status: 'online' } },
  ];
  AppState.roles.srv1 = [];
  window.renderMembersList('srv1');
  const row = document.querySelector('.member-item');
  assert.ok(row, 'a member row rendered');
  assert.equal(row.getAttribute('role'), 'listitem', 'row keeps listitem semantics');
  assert.equal(row.getAttribute('tabindex'), '0', 'row is a keyboard tab stop');

  for (const key of ['Enter', ' ']) {
    const before = profileFetchCalls;
    row.focus();
    const ev = new window.KeyboardEvent('keydown', {
      key, bubbles: true, cancelable: true,
    });
    row.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${key} default is prevented (no Space scroll)`);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(profileFetchCalls, before + 1, `${key} opens the member profile`);
    assert.equal(row.getAttribute('tabindex'), '0', `${key} leaves the row a keyboard tab stop`);
  }
});
