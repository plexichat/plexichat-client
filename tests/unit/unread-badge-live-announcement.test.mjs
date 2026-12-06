/**
 * Channel unread badges are repainted in place on every gateway event. A bare
 * textContent/aria-label update is invisible to assistive tech, so the live
 * badge must carry role=status (aria-live=polite) before its text changes.
 * Assertions are scalar/attribute only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = {
  unreadCounts: {},
  channels: {},
  servers: [],
  currentServer: null,
  currentUser: null,
  lastRead: {},
};

const { updateUnreadUI } = await import(
  '../../src/js/modules/servers/parts/server-unread-create.js'
);

function addCanonicalChannel(id) {
  const item = document.createElement('div');
  item.className = 'channel-item';
  item.setAttribute('data-channel-id', id);
  // Canonical channel-list markup: no live semantics until updateUnreadUI().
  item.innerHTML = '<span class="unread-count-badge" title="1 unread message" aria-label="1 unread message">1</span>';
  document.body.appendChild(item);
  return item;
}

test('live badge update installs polite status semantics and paints the new count', () => {
  document.body.innerHTML = '';
  AppState.unreadCounts = { c1: 4 };
  const item = addCanonicalChannel('c1');
  const badge = item.querySelector('.unread-count-badge');
  assert.equal(badge.getAttribute('role'), null, 'canonical badge starts without a live role');
  assert.equal(badge.getAttribute('aria-live'), null);

  updateUnreadUI();

  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(badge.textContent, '4');
  assert.equal(badge.getAttribute('aria-label'), '4 unread messages');
});

test('later count bumps keep the same live region and update its text', () => {
  document.body.innerHTML = '';
  AppState.unreadCounts = { c2: 2 };
  const item = addCanonicalChannel('c2');
  updateUnreadUI();
  const badge = item.querySelector('.unread-count-badge');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.textContent, '2');

  AppState.unreadCounts = { c2: 7 };
  updateUnreadUI();
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.textContent, '7');
  assert.equal(badge.getAttribute('aria-label'), '7 unread messages');
});

test('a newly mounted live badge also gets status semantics', () => {
  document.body.innerHTML = '';
  AppState.unreadCounts = { c3: 3 };
  const item = document.createElement('div');
  item.className = 'channel-item';
  item.setAttribute('data-channel-id', 'c3');
  document.body.appendChild(item);

  updateUnreadUI();

  const badge = item.querySelector('.unread-count-badge');
  assert.equal(badge !== null, true, 'badge mounted on first unread event');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.textContent, '3');
});
