// DM and mention notification preferences are per-user on the server
// (`notif_settings.dm_notifications` is keyed by user_id). Their local mirror
// must therefore be namespaced by user id: a same-browser account switch must
// not hand user A's "off" choice to user B. Scalar/boolean assertions only —
// no happy-dom DOM deep-diff (those OOM under the shared test heap cap).
// Purely behavioral: drive the real change handlers and assert on the keys they
// write; do not import implementation helpers (shared-module graph ordering in
// node --test makes named imports order-fragile across test files).
import test from 'node:test';
import assert from 'node:assert/strict';

function makeInput(id) {
    return {
        id,
        checked: true,
        listeners: Object.create(null),
        addEventListener(type, fn) {
            (this.listeners[type] ||= []).push(fn);
        },
        fire(type) {
            for (const fn of this.listeners[type] || []) fn({ target: this });
        },
    };
}

const IDS = [
    'dm-notifications',
    'mention-notifications',
    'desktop-notifications',
    'notification-sounds',
    'compact-mode',
    'always-show-timestamps',
    'collapsible-sidebar',
    'font-size',
    'font-size-value',
];

const store = new Map();
const AppState = { currentUser: null };

function installGlobals() {
    globalThis.localStorage = {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    };
    globalThis.window = {
        AppState,
        addEventListener() {},
        PlexiTheme: { getDefaultTheme: () => 'ocean', getDefaultAccent: () => '#54a98c' },
        showToast() {},
    };
    globalThis.document = {
        getElementById: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        body: { classList: { toggle() {}, add() {}, remove() {} } },
        documentElement: { style: { setProperty() {} } },
    };
}
installGlobals();

const { setupTheme } = await import(
    '../../src/js/settings/appearance/index.js'
);

function bind() {
    const inputs = new Map(IDS.map((id) => [id, makeInput(id)]));
    globalThis.document.getElementById = (id) => inputs.get(id) ?? null;
    setupTheme();
    return inputs;
}

function turnOff(inputs, id) {
    inputs.get(id).checked = false;
    inputs.get(id).fire('change');
}

test('switching accounts does not carry A DM/mention preference to B', () => {
    installGlobals();
    store.clear();

    // User A opens settings and turns both notifications off.
    AppState.currentUser = { id: 'user-A' };
    localStorage.setItem('plexichat-active-user-id', 'user-A');
    const aInputs = bind();
    turnOff(aInputs, 'dm-notifications');
    turnOff(aInputs, 'mention-notifications');

    assert.equal(store.get('plexichat-dm-notif:user-A'), 'false');
    assert.equal(store.get('plexichat-mention-notif:user-A'), 'false');
    // Nothing was written to a shared, cross-account key.
    assert.equal(store.has('plexichat-dm-notif'), false);
    assert.equal(store.has('plexichat-mention-notif'), false);

    // Same tab, account switch to B. B opens settings: the toggles must come
    // up at their default (on), not inherited from A's "off" choice.
    AppState.currentUser = { id: 'user-B' };
    localStorage.setItem('plexichat-active-user-id', 'user-B');
    const bInputs = bind();
    assert.equal(bInputs.get('dm-notifications').checked, true);
    assert.equal(bInputs.get('mention-notifications').checked, true);

    // B flipping a toggle writes only to B's key; A's stored choice is intact.
    turnOff(bInputs, 'dm-notifications');
    assert.equal(store.get('plexichat-dm-notif:user-B'), 'false');
    assert.equal(store.get('plexichat-dm-notif:user-A'), 'false');
    assert.equal(store.get('plexichat-mention-notif:user-A'), 'false');
});

test('the active-user marker scopes keys when AppState is not yet populated', () => {
    installGlobals();
    store.clear();
    // Settings boot binds handlers before /me resolves: AppState has no user,
    // but the account-switch marker is already set from app boot.
    AppState.currentUser = null;
    localStorage.setItem('plexichat-active-user-id', 'user-C');
    const inputs = bind();
    turnOff(inputs, 'dm-notifications');
    assert.equal(store.get('plexichat-dm-notif:user-C'), 'false');
    assert.equal(store.has('plexichat-dm-notif'), false);
});

test('numeric user ids are coerced into the namespaced key', () => {
    installGlobals();
    store.clear();
    AppState.currentUser = { id: 42 };
    localStorage.setItem('plexichat-active-user-id', '42');
    const inputs = bind();
    turnOff(inputs, 'mention-notifications');
    assert.equal(store.get('plexichat-mention-notif:42'), 'false');
});
