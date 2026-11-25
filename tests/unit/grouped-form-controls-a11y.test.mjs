// A11y regression: repeated form controls (theme picks, notification switches,
// bot capability checkboxes, server-template radios and the role-permission
// checkboxes) were individually labelled but sat in unlabelled containers.
// Screen-reader users heard each option's name but never what the *set* was
// for. Each container now exposes group/radiogroup semantics and points at a
// visible label with aria-labelledby.
//
// Scalar/boolean source-attribute assertions only: no happy-dom DOM deep-diff
// (see scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const SETTINGS = read('src/settings.html');
const APP = read('src/app.html');
const ROLES = read('src/js/modules/servers/parts/server-roles.js');

/** Assert a group container names itself via a visible, non-empty label. */
function assertLabelledGroup(src, { id, labelText, container, role, controls, min }) {
  const labelRe = new RegExp(`id="${id}"[^>]*>\\s*${labelText}\\s*<`, 'i');
  assert.match(src, labelRe, `visible label "${labelText}" carries id="${id}"`);
  assert.ok(src.includes(`aria-labelledby="${id}"`), `group references ${id}`);
  assert.ok(src.includes(container), `expected group container: ${container}`);
  assert.ok(src.includes(`role="${role}"`), `group exposes role="${role}"`);
  const found = (src.match(controls) || []).length;
  assert.ok(found >= min, `expected at least ${min} controls, found ${found}`);
}

test('appearance radio groups expose radiogroup semantics with visible labels', () => {
  assertLabelledGroup(SETTINGS, {
    id: 'layout-mode-group-label', labelText: 'Layout Mode',
    container: '<div class="layout-mode-options" role="radiogroup" aria-labelledby="layout-mode-group-label">',
    role: 'radiogroup', controls: /name="layout-mode"/g, min: 2,
  });
  assertLabelledGroup(SETTINGS, {
    id: 'theme-group-label', labelText: 'Color Theme',
    container: '<div class="theme-options" role="radiogroup" aria-labelledby="theme-group-label">',
    role: 'radiogroup', controls: /name="theme"/g, min: 8,
  });
  assertLabelledGroup(SETTINGS, {
    id: 'accent-group-label', labelText: 'Accent Color',
    container: '<div class="accent-options" role="radiogroup" aria-labelledby="accent-group-label">',
    role: 'radiogroup', controls: /name="accent"/g, min: 14,
  });
});

test('notification switch group is labelled, not title/placeholder-only', () => {
  assertLabelledGroup(SETTINGS, {
    id: 'notification-preferences-group-label', labelText: 'Notification Preferences',
    container: '<div class="settings-card" role="group" aria-labelledby="notification-preferences-group-label">',
    role: 'group', controls: /role="switch"/g, min: 30,
  });
  // The group name comes from visible text, not a title or placeholder.
  assert.ok(!/aria-label="Notification Preferences"/.test(SETTINGS),
    'group name is a real visible label, not a tooltip/aria substitute');
});

test('bot capability checkbox group is labelled by visible text', () => {
  assertLabelledGroup(SETTINGS, {
    id: 'app-capabilities-group-label', labelText: 'Bot Capabilities',
    container: '<div class="checkbox-group" id="app-capabilities" role="group" aria-labelledby="app-capabilities-group-label">',
    role: 'group', controls: /type="checkbox" id="cap-/g, min: 4,
  });
});

test('create-server template radios are a labelled radiogroup', () => {
  assertLabelledGroup(APP, {
    id: 'server-template-group-label', labelText: 'Choose a Template',
    container: '<div class="server-templates" role="radiogroup" aria-labelledby="server-template-group-label">',
    role: 'radiogroup', controls: /name="server-template"/g, min: 5,
  });
});

test('role permission checkboxes are a labelled group', () => {
  assertLabelledGroup(ROLES, {
    id: 'role-permissions-group-label', labelText: 'Permissions',
    container: '<div class="permissions-list" role="group" aria-labelledby="role-permissions-group-label">',
    role: 'group', controls: /class="perm-checkbox"/g, min: 1,
  });
});

test('every group label id referenced by these files is unique and resolvable', () => {
  const ids = [
    'layout-mode-group-label', 'theme-group-label', 'accent-group-label',
    'notification-preferences-group-label', 'app-capabilities-group-label',
    'server-template-group-label', 'role-permissions-group-label',
  ];
  for (const id of ids) {
    for (const src of [SETTINGS, APP, ROLES]) {
      const occurrences = (src.match(new RegExp(`id="${id}"`, 'g')) || []).length;
      assert.ok(occurrences <= 1, `${id} must not be duplicated (found ${occurrences})`);
    }
    assert.ok([SETTINGS, APP, ROLES].some((src) => src.includes(`id="${id}"`)),
      `${id} must exist as a visible label`);
  }
});
