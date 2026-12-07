/**
 * UX-73: the server-settings modal tab rail exposed aria-selected but was not
 * an ARIA tab widget — no named tablist, no role=tab, no aria-controls, no
 * roving Tab stop, and no keyboard navigation. Plain stubs, scalar/attribute
 * assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyServerSettingsTabSemantics,
  resolveServerSettingsTabIndex,
  selectServerSettingsTab,
} from '../../src/js/modules/servers/parts/server-settings-tabs.js';

function stub(attrs = {}) {
  return {
    id: attrs.id || '',
    dataset: attrs.dataset || {},
    attrs: {},
    classList: {
      active: false,
      toggle(name, on) { if (name === 'active') this.active = Boolean(on); },
    },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
  };
}

function rail() {
  const sections = ['overview', 'roles', 'delete'];
  return {
    tablist: stub(),
    tabs: sections.map((tab) => stub({ dataset: { tab } })),
    panels: sections.map((tab) => stub({ id: `panel-${tab}` })),
    dividers: [stub()],
  };
}

test('server settings rail is a labelled tablist of tabs with a roving Tab stop', () => {
  const { tablist, tabs, panels, dividers } = rail();
  applyServerSettingsTabSemantics({ tablist, tabs, panels, dividers });

  assert.equal(tablist.getAttribute('role'), 'tablist', 'rail is an ARIA tablist');
  assert.ok((tablist.getAttribute('aria-label') || '').trim().length > 0, 'tablist is labelled');
  assert.equal(dividers[0].getAttribute('role'), 'presentation', 'divider is presentational');
  assert.equal(tabs[0].getAttribute('role'), 'tab', 'button is a tab');
  assert.equal(tabs[0].getAttribute('aria-controls'), 'panel-overview', 'tab points at its panel');
  assert.equal(tabs[0].getAttribute('tabindex'), '0', 'selected tab is the Tab stop');
  assert.equal(tabs[1].getAttribute('tabindex'), '-1', 'other tabs are out of the tab order');
  assert.equal(panels[0].getAttribute('role'), 'tabpanel', 'panel is a tabpanel');
  assert.equal(panels[0].getAttribute('aria-labelledby'), 'server-settings-tab-overview', 'panel labelled by tab');
});

test('selection moves aria-selected, the roving Tab stop and the active panel', () => {
  const { tabs, panels } = rail();
  applyServerSettingsTabSemantics({ tabs, panels });
  selectServerSettingsTab({ tabs, panels, selected: tabs[1] });

  assert.equal(tabs[1].getAttribute('aria-selected'), 'true', 'clicked tab is selected');
  assert.equal(tabs[1].getAttribute('tabindex'), '0', 'clicked tab becomes the Tab stop');
  assert.equal(tabs[0].getAttribute('aria-selected'), 'false', 'previous tab is deselected');
  assert.equal(tabs[0].getAttribute('tabindex'), '-1', 'previous tab leaves the tab order');
  assert.equal(panels[1].classList.active, true, 'matching panel is active');
  assert.equal(panels[0].classList.active, false, 'previous panel is hidden');
});

test('arrow / Home / End keys resolve tab targets; selection never writes a live region', () => {
  assert.equal(resolveServerSettingsTabIndex({ count: 3, current: 0, key: 'ArrowRight' }), 1);
  assert.equal(resolveServerSettingsTabIndex({ count: 3, current: 0, key: 'ArrowLeft' }), 2);
  assert.equal(resolveServerSettingsTabIndex({ count: 3, current: 1, key: 'Home' }), 0);
  assert.equal(resolveServerSettingsTabIndex({ count: 3, current: 1, key: 'End' }), 2);
  assert.equal(resolveServerSettingsTabIndex({ count: 3, current: 1, key: 'Enter' }), -1);

  const semantics = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-settings-tabs.js', import.meta.url), 'utf8',
  );
  assert.doesNotMatch(semantics, /aria-live/, 'tab selection does not announce through a live region');
});

test('server settings modal actually wires the tab semantics helpers', () => {
  const src = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url), 'utf8',
  );
  assert.match(src, /applyServerSettingsTabSemantics\(/, 'static semantics are applied on creation');
  assert.match(src, /selectServerSettingsTab\(/, 'selection keeps ARIA state in sync');
  assert.match(src, /resolveServerSettingsTabIndex\(/, 'keyboard navigation is bound');
});
