/**
 * Server-settings tab semantics.
 *
 * The server-settings modal rail is a set of buttons that swap in-page
 * panels. Marking the current button with aria-selected is not enough:
 * assistive tech needs the surrounding ARIA tabs contract — a named tablist,
 * role=tab on each button, aria-controls pointing at its panel, a single
 * roving Tab stop, and role=tabpanel on the panels. The state transitions are
 * plain-object driven so they are testable without a DOM implementation.
 */

export const TABLIST_LABEL = 'Server settings sections';

/**
 * Apply the static tab-widget contract to a rail of buttons. Each stub only
 * needs setAttribute / dataset (and optionally id) — no DOM implementation.
 */
export function applyServerSettingsTabSemantics({
  tablist,
  tabs = [],
  panels = [],
  dividers = [],
  label = TABLIST_LABEL,
} = {}) {
  if (tablist && typeof tablist.setAttribute === 'function') {
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', label);
  }
  // A visual divider is presentational inside a tablist, not another tab.
  dividers.forEach((divider) => divider?.setAttribute?.('role', 'presentation'));
  tabs.forEach((tab, index) => {
    if (!tab || typeof tab.setAttribute !== 'function') return;
    const section = tab.dataset?.tab;
    if (section) {
      tab.id = `server-settings-tab-${section}`;
      tab.setAttribute('aria-controls', `panel-${section}`);
    }
    tab.setAttribute('role', 'tab');
    tab.setAttribute('tabindex', index === 0 ? '0' : '-1');
  });
  panels.forEach((panel) => {
    if (!panel || typeof panel.setAttribute !== 'function') return;
    panel.setAttribute('role', 'tabpanel');
    const section = String(panel.id || '').replace(/^panel-/, '');
    if (section) panel.setAttribute('aria-labelledby', `server-settings-tab-${section}`);
  });
}

/**
 * Reflect a newly selected tab: aria-selected, one roving Tab stop, and the
 * matching panel's active class. Selection is exposed via aria-selected, not
 * announced through a live region — no status message is written here.
 */
export function selectServerSettingsTab({ tabs = [], panels = [], selected } = {}) {
  const section = selected?.dataset?.tab;
  tabs.forEach((tab) => {
    if (!tab || typeof tab.setAttribute !== 'function') return;
    const isSelected = tab === selected;
    tab.classList?.toggle?.('active', isSelected);
    tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    tab.setAttribute('tabindex', isSelected ? '0' : '-1');
  });
  panels.forEach((panel) => {
    if (!panel?.classList?.toggle) return;
    panel.classList.toggle('active', Boolean(section) && panel.id === `panel-${section}`);
  });
}

/**
 * Pure ARIA-tabs key resolution. Returns the target index, or -1 when the key
 * is not a tab-navigation key so callers leave default behaviour untouched.
 */
export function resolveServerSettingsTabIndex({ count = 0, current = 0, key } = {}) {
  const total = Number(count) || 0;
  if (total < 1) return -1;
  const from = Number(current) || 0;
  switch (key) {
    case 'Home': return 0;
    case 'End': return total - 1;
    case 'ArrowRight':
    case 'ArrowDown': return (from + 1) % total;
    case 'ArrowLeft':
    case 'ArrowUp': return (from - 1 + total) % total;
    default: return -1;
  }
}
