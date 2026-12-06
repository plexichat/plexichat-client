// Per-user profile accent display: only a strict #rrggbb value may reach the
// avatar ring, the ring is scoped to the profile modal, and an unset/withheld
// accent leaves the avatar untouched. Scalar/attribute assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_PROFILE_ACCENT_LENGTH,
  normalizeProfileAccent,
  profileAccentColor,
  syncProfileAccent,
} from '../../src/js/profile-accent.js';

function stubAvatarEl() {
  const props = new Map();
  const toggled = [];
  return {
    props,
    toggled,
    style: {
      setProperty(name, value) { props.set(name, value); },
      removeProperty(name) { props.delete(name); },
    },
    classList: {
      toggle(name, force) { toggled.push([name, force]); },
    },
  };
}

test('accent normalization accepts only six-digit hex and lowercases it', () => {
  assert.equal(normalizeProfileAccent('#A1B2C3'), '#a1b2c3');
  assert.equal(normalizeProfileAccent('  #00ff88 '), '#00ff88');
  assert.equal(MAX_PROFILE_ACCENT_LENGTH, 7);
});

test('accent normalization rejects everything else', () => {
  for (const value of [
    undefined,
    null,
    42,
    '',
    'red',
    '#fff',
    '#1234567',
    '#12345',
    '123456',
    '#gggggg',
    '#12345;',
    'rgb(1,2,3)',
    'url(https://evil.example/x)',
    '<script>alert(1)</script>',
  ]) {
    assert.equal(normalizeProfileAccent(value), '', String(value));
  }
});

test('accent extraction unwraps envelope and flat profiles', () => {
  assert.equal(profileAccentColor({ accent_color: '#ABCDEF' }), '#abcdef');
  assert.equal(profileAccentColor({ profile: { accent_color: '#010203' } }), '#010203');
  assert.equal(profileAccentColor(null), '');
  assert.equal(profileAccentColor({ profile: { user_id: '1' } }), '');
  assert.equal(profileAccentColor({ error: { message: 'boom' } }), '');
});

test('sync paints a validated accent as a custom property and ring class', () => {
  const el = stubAvatarEl();
  assert.equal(syncProfileAccent(el, { profile: { accent_color: '#A1B2C3' } }), true);
  assert.equal(el.props.get('--profile-accent'), '#a1b2c3');
  assert.deepEqual(el.toggled, [['profile-accent-ring', true]]);
  assert.equal(syncProfileAccent(null, { accent_color: '#abcdef' }), false);
});

test('sync clears the property and ring when unset or invalid', () => {
  const el = stubAvatarEl();
  syncProfileAccent(el, { accent_color: '#abcdef' });
  syncProfileAccent(el, null);
  assert.equal(el.props.has('--profile-accent'), false);
  assert.deepEqual(el.toggled.at(-1), ['profile-accent-ring', false]);

  syncProfileAccent(el, { accent_color: 'javascript:alert(1)' });
  assert.equal(el.props.has('--profile-accent'), false);
  assert.deepEqual(el.toggled.at(-1), ['profile-accent-ring', false]);
});

test('both profile modal paths paint through the helper', () => {
  const membersSrc = readFileSync(new URL('../../src/js/members.js', import.meta.url), 'utf8');
  assert.match(membersSrc, /syncProfileAccent/);
  assert.match(membersSrc, /getUserProfile\(userId\)/);
  const friendsSrc = readFileSync(
    new URL('../../src/js/friends/profile/index.js', import.meta.url),
    'utf8',
  );
  assert.match(friendsSrc, /syncProfileAccent/);
  assert.match(friendsSrc, /getUserProfile/);
});

test('the accent ring is scoped to the profile avatar, never the app root', () => {
  const css = readFileSync(
    new URL('../../src/css/features/profile.css', import.meta.url),
    'utf8',
  );
  assert.match(css, /\.profile-avatar\.profile-accent-ring\s*\{[^}]*var\(--profile-accent\)/);
  assert.doesNotMatch(css, /:root[^}]*--profile-accent/);
  assert.doesNotMatch(css, /body[^}]*--profile-accent/);
});
