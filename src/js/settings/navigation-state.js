/**
 * Settings sidebar active-section persistence.
 *
 * Every in-app link to the settings page is a plain `/settings` URL with no
 * hash, so the sidebar always fell back to its first tab. Keep the last section
 * in ONE bounded, owner-scoped localStorage slot and restore it on a hash-less
 * entry. The owner is part of the payload: a different account never reads the
 * previous account's tab, and observing a new owner clears the slot outright.
 *
 * This lives outside navigation.js so it can be installed by the bootstrap as
 * a wrapper around the base setup; it does not duplicate the tab activation or
 * ARIA logic (a synthetic click reuses the existing setupNavigation handler).
 *
 * @module settings/navigation-state
 */
import { readStorage, writeStorage, removeStorage } from '../storage.js';

export const SETTINGS_NAV_STATE_KEY = 'plexichat-settings-nav-state';
export const SETTINGS_NAV_MAX_SECTION_LENGTH = 64;
const SECTION_RE = /^[a-zA-Z0-9_-]+$/;
const USER_MARKER_KEY = 'plexichat-active-user-id';

let _owner;
let _clickBound = false;
let _historyBound = false;
let _restoring = false;

/** Identity scope for the slot: signed-in user, else the reconciled marker. */
export function settingsNavOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state?.currentUser?.id ?? readStorage(USER_MARKER_KEY);
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/**
 * Fail-closed account-switch seam, matching the four in-memory owner seams.
 * Called on every reconcile by app/lifecycle.js; an identity change discards
 * the persisted tab so the next account starts at its own default.
 * @returns {string} the owner whose navigation state is now current
 */
export function syncSettingsNavOwner(owner = settingsNavOwner()) {
    if (owner === _owner) return owner;
    const hadOwner = _owner !== undefined;
    _owner = owner;
    if (hadOwner) removeStorage(SETTINGS_NAV_STATE_KEY);
    return owner;
}
if (typeof window !== 'undefined' && window.addEventListener) {
    window.syncSettingsNavOwner = syncSettingsNavOwner;
}

function readSaved() {
    const raw = readStorage(SETTINGS_NAV_STATE_KEY);
    if (raw === null) return null;
    let saved;
    try {
        saved = JSON.parse(raw);
    } catch {
        removeStorage(SETTINGS_NAV_STATE_KEY);
        return null;
    }
    const valid = saved && typeof saved === 'object' && !Array.isArray(saved)
        && typeof saved.owner === 'string'
        && typeof saved.section === 'string'
        && saved.section.length > 0
        && saved.section.length <= SETTINGS_NAV_MAX_SECTION_LENGTH
        && SECTION_RE.test(saved.section);
    if (!valid) {
        removeStorage(SETTINGS_NAV_STATE_KEY);
        return null;
    }
    return saved;
}

/** Restore the saved section only when it belongs to the current account. */
export function readSavedSection(owner = settingsNavOwner()) {
    syncSettingsNavOwner(owner);
    const saved = readSaved();
    if (!saved) return '';
    if (saved.owner !== owner) {
        removeStorage(SETTINGS_NAV_STATE_KEY);
        return '';
    }
    return saved.section;
}

/** Persist one section for the current account. Returns whether it was stored. */
export function saveSection(section, owner = settingsNavOwner()) {
    syncSettingsNavOwner(owner);
    if (typeof section !== 'string' || !SECTION_RE.test(section)
        || section.length > SETTINGS_NAV_MAX_SECTION_LENGTH) return false;
    return writeStorage(SETTINGS_NAV_STATE_KEY, JSON.stringify({ owner, section }));
}

function bindClickPersistence() {
    if (_clickBound || typeof document === 'undefined' || !document.addEventListener) return;
    _clickBound = true;
    // Capture phase: navigation.js stops propagation on the link itself, so a
    // bubble-phase listener here would never see the click.
    document.addEventListener('click', (event) => {
        if (_restoring) return;
        const target = event?.target;
        const link = target && typeof target.closest === 'function'
            ? target.closest('.settings-nav a[data-section]')
            : null;
        if (link?.dataset?.section) saveSection(link.dataset.section);
    }, true);
}

function activeSectionLink() {
    return typeof document !== 'undefined' && typeof document.querySelector === 'function'
        ? document.querySelector('.settings-nav a[data-section].active')
        : null;
}

/**
 * Name the section on the current history entry. A hash-less entry created
 * before any tab was clicked has nothing in the URL to restore from, so Back
 * used to snap to the first tab; history.state survives Back/Forward and
 * lets navigation.js reopen what that entry was actually showing.
 */
function seedHistoryState() {
    const history = globalThis.window?.history;
    const location = globalThis.window?.location;
    if (!history || typeof history.replaceState !== 'function') return;
    const section = activeSectionLink()?.dataset?.section;
    if (!section) return;
    const current = history.state;
    const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    if (base.settingsSection === section) return;
    const next = { ...base, settingsSection: section };
    try {
        if (typeof location?.href === 'string') history.replaceState(next, '', location.href);
        else history.replaceState(next, '');
    } catch {
        // Locked-down history in some embeds; persistence is best effort.
    }
}

function bindHistoryPersistence() {
    if (_historyBound || typeof window === 'undefined' || !window.addEventListener) return;
    _historyBound = true;
    // Back/Forward (and manual hash edits) move the visible section after the
    // base setup has run; keep the persisted slot in step so a later
    // hash-less visit reopens the section the user actually left on.
    const sync = () => {
        if (_restoring) return;
        const section = activeSectionLink()?.dataset?.section;
        if (section) saveSection(section);
        seedHistoryState();
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
}

/**
 * Wrap the base setupNavigation: remember clicks, honour URL hash deep links,
 * and restore the saved tab on a hash-less visit.
 * @param {() => void} baseSetup the existing setupNavigation implementation
 */
export function installPersistentNavigation(baseSetup) {
    bindClickPersistence();
    baseSetup();
    // Registered after baseSetup so its popstate/hashchange handler runs after
    // the base one has applied the URL.
    bindHistoryPersistence();

    const hashSection = window.location.hash.slice(1);
    const links = [...document.querySelectorAll('.settings-nav a[data-section]')];
    // Only a hash naming a real settings section is an explicit deep link.
    // The page also has ordinary anchors (the skip link's #settings-main);
    // treating those as section intent overwrote the saved pane with the
    // first tab on every reload after using the skip link.
    const hashTarget = hashSection
        ? links.find((link) => link.dataset.section === hashSection)
        : null;
    if (hashTarget) {
        // A deep link is explicit intent; make a later plain /settings agree.
        const active = document.querySelector('.settings-nav a[data-section].active');
        if (active?.dataset?.section) saveSection(active.dataset.section);
        seedHistoryState();
        return;
    }

    const saved = readSavedSection();
    if (!saved) {
        seedHistoryState();
        return;
    }
    const target = links.find((link) => link.dataset.section === saved);
    // links[0] is already active after the base setup; avoid a redundant click.
    if (!target || target === links[0]) {
        seedHistoryState();
        return;
    }
    _restoring = true;
    // A restore must leave the URL alone: pushing `#profile` here would make
    // Back land on the hash-less page, which promptly restores `#profile`
    // again -- an inescapable loop. Suppress the base handler's pushState for
    // this one synchronous dispatch only.
    const history = window.history;
    const pushState = history && history.pushState;
    try {
        if (history && typeof pushState === 'function') history.pushState = () => {};
        if (typeof target.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
            target.dispatchEvent(new MouseEvent('click', { bubbles: false }));
        } else if (typeof target.dispatch === 'function') {
            // Minimal test stub: direct invocation of the registered handlers.
            target.dispatch();
        } else {
            target.click();
        }
    } finally {
        if (history && typeof pushState === 'function') history.pushState = pushState;
        _restoring = false;
    }
    seedHistoryState();
}
