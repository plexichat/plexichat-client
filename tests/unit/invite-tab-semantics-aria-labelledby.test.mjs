/**
 * Invite-modal tabpanels must be labelled by their controlling role=tab.
 * The widget set role=tabpanel but never gave its tabs stable ids or linked
 * the panels with aria-labelledby, unlike the sibling server-settings tab
 * rail. Plain stubs only -- scalar/attribute assertions, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInviteTabSemantics,
  inviteTabId,
} from '../../src/js/modules/servers/parts/invite-tab-semantics.js';

function stub({ id, dataset = {} } = {}) {
  return {
    id,
    dataset,
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name)
        ? this.attrs[name]
        : null;
    },
  };
}

function fixture() {
  const tablist = stub();
  const tabs = [
    stub({ dataset: { tab: 'code' } }),
    stub({ dataset: { tab: 'friends' } }),
  ];
  const panels = [
    stub({ id: 'invite-code-tab' }),
    stub({ id: 'invite-friends-tab' }),
  ];
  applyInviteTabSemantics({ tablist, tabs, panels });
  return { tablist, tabs, panels };
}

test('each invite tab gets a stable id and points at its panel', () => {
  const { tabs } = fixture();
  assert.equal(inviteTabId('code'), 'invite-tab-code');
  assert.equal(tabs[0].id, 'invite-tab-code');
  assert.equal(tabs[0].getAttribute('role'), 'tab');
  assert.equal(tabs[0].getAttribute('aria-controls'), 'invite-code-tab');
  assert.equal(tabs[1].id, 'invite-tab-friends');
  assert.equal(tabs[1].getAttribute('aria-controls'), 'invite-friends-tab');
});

test('each tabpanel is labelled by the id of its controlling tab', () => {
  const { tabs, panels } = fixture();
  const ids = new Set(tabs.map((tab) => tab.id));
  panels.forEach((panel, i) => {
    assert.equal(panel.getAttribute('role'), 'tabpanel');
    const label = panel.getAttribute('aria-labelledby');
    assert.equal(label, tabs[i].id);
    assert.equal(ids.has(label), true, 'aria-labelledby resolves to a real tab');
  });
});

test('re-applying after tabs are re-cloned keeps ids and labels in sync', () => {
  const { panels } = fixture();
  const recloned = [
    stub({ dataset: { tab: 'code' } }),
    stub({ dataset: { tab: 'friends' } }),
  ];
  assert.equal(recloned[0].id, undefined, 'clones start without ids');
  applyInviteTabSemantics({ tabs: recloned, panels });
  assert.equal(recloned[0].id, 'invite-tab-code');
  assert.equal(recloned[1].id, 'invite-tab-friends');
  assert.equal(panels[0].getAttribute('aria-labelledby'), 'invite-tab-code');
  assert.equal(panels[1].getAttribute('aria-labelledby'), 'invite-tab-friends');
});

test('the tablist keeps its accessible name', () => {
  const { tablist } = fixture();
  assert.equal(tablist.getAttribute('role'), 'tablist');
  assert.equal(tablist.getAttribute('aria-label'), 'Invite options');
});
