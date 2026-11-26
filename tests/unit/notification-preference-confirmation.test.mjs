import test from 'node:test';
import assert from 'node:assert/strict';

// Bounded regression: the Notifications settings panel exposes DM and mention
// preference toggles. Users must get a confirmation when they flip one, and the
// choice must survive a reload. Plain stubs + scalar assertions only — no
// happy-dom DOM deep-diff.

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
const inputs = new Map(IDS.map((id) => [id, makeInput(id)]));
const store = new Map();
const toasts = [];

globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
};
globalThis.document = {
    getElementById: (id) => inputs.get(id) ?? null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    body: { classList: { toggle() {}, add() {}, remove() {} } },
    documentElement: { style: { setProperty() {} } },
};
globalThis.window = {
    addEventListener: () => {},
    PlexiTheme: { getDefaultTheme: () => 'ocean', getDefaultAccent: () => '#54a98c' },
    showToast: (message, type) => toasts.push({ message, type }),
};

const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
setupTheme();

test('the DM notification toggle has a change handler', () => {
    assert.equal((inputs.get('dm-notifications').listeners.change || []).length > 0, true);
});

test('the mention notification toggle has a change handler', () => {
    assert.equal((inputs.get('mention-notifications').listeners.change || []).length > 0, true);
});

test('flipping the DM notification toggle is confirmed to the user', () => {
    const input = inputs.get('dm-notifications');
    input.checked = false;
    input.fire('change');
    assert.equal(toasts.some((t) => t.message.includes('Direct message notifications')), true);
});

test('flipping the mention notification toggle is confirmed to the user', () => {
    const input = inputs.get('mention-notifications');
    input.checked = false;
    input.fire('change');
    assert.equal(toasts.some((t) => t.message.includes('Mention notifications')), true);
});

test('the DM notification preference is persisted', () => {
    assert.equal(store.get('plexichat-dm-notif'), 'false');
});

test('the mention notification preference is persisted', () => {
    assert.equal(store.get('plexichat-mention-notif'), 'false');
});
