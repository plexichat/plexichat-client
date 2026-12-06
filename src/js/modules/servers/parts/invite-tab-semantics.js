/**
 * Invite-modal tab semantics, plain-object driven so the ARIA contract is
 * testable without a DOM implementation.
 *
 * The invite panels carry ids like `invite-code-tab`, but the controlling
 * buttons previously had no stable id, so each role=tabpanel lacked an
 * aria-labelledby target. Derive the tab id from the same section key and
 * apply it on every setup call (the modal re-clones its tabs when it opens),
 * keeping ids and panel labels in sync across re-renders.
 */

export const INVITE_TABLIST_LABEL = 'Invite options';

/** Stable id for the tab that controls the panel of `section`. */
export function inviteTabId(section) {
  return `invite-tab-${section}`;
}

/**
 * Apply the static tab-widget contract. Stubs only need `id`, `dataset` and
 * `setAttribute` -- no DOM implementation required.
 */
export function applyInviteTabSemantics({
  tablist,
  tabs = [],
  panels = [],
  label = INVITE_TABLIST_LABEL,
} = {}) {
  if (tablist && typeof tablist.setAttribute === 'function') {
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', label);
  }
  tabs.forEach((tab) => {
    if (!tab || typeof tab.setAttribute !== 'function') return;
    const section = tab.dataset?.tab;
    if (section) {
      tab.id = inviteTabId(section);
      tab.setAttribute('aria-controls', `invite-${section}-tab`);
    }
    tab.setAttribute('role', 'tab');
  });
  panels.forEach((panel) => {
    if (!panel || typeof panel.setAttribute !== 'function') return;
    panel.setAttribute('role', 'tabpanel');
    const section = String(panel.id || '')
      .replace(/^invite-/, '')
      .replace(/-tab$/, '');
    if (section) panel.setAttribute('aria-labelledby', inviteTabId(section));
  });
}
