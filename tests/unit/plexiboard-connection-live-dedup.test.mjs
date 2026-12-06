/**
 * A11y regression (WCAG 4.1.3 Status Messages): the PlexiBoard connection
 * badge is a persistent polite live region. Remote presence heartbeats call
 * updateConnectionState() with the same state again and again; rewriting the
 * identical label re-announced it on every tick. Repaints are now gated on a
 * real text change. Plain object stubs and scalar/attribute assertions only,
 * no DOM library and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE_URL = new URL('../../src/js/suite/apps/plexiboard/presence.js', import.meta.url);
const {
    connectionLabel,
    normalizeConnection,
    updateConnectionState,
} = await import(SOURCE_URL);

function stubBadge() {
    const attrs = Object.create(null);
    let text = '';
    let writes = 0;
    const iconNode = { className: '' };
    const textNode = {
        get textContent() { return text; },
        set textContent(value) { text = String(value); writes += 1; },
    };
    return {
        dataset: Object.create(null),
        setAttribute(name, value) { attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        querySelector(selector) { return selector === 'i' ? iconNode : null; },
        lastChild: textNode,
        get textWrites() { return writes; },
        get iconClass() { return iconNode.className; },
    };
}

function stubRoot(badge) {
    return {
        querySelector(selector) {
            return selector === '.plexiboard-connection' ? badge : null;
        },
    };
}

test('connection copy is a stable scalar for unchanged state', () => {
    assert.equal(normalizeConnection('live'), 'live');
    assert.equal(normalizeConnection('bogus'), 'offline');
    assert.equal(connectionLabel('reconnecting'), 'Reconnecting…');
});

test('repeated identical connection states write the badge once', () => {
    const badge = stubBadge();
    const root = stubRoot(badge);

    updateConnectionState(root, 'live');
    assert.equal(badge.dataset.connection, 'live');
    assert.equal(badge.lastChild.textContent, ' Live');
    assert.equal(badge.textWrites, 1);
    assert.equal(badge.iconClass, 'ph ph-wifi-high plexiboard-connection-icon');

    for (let i = 0; i < 25; i += 1) updateConnectionState(root, 'live');
    assert.equal(badge.lastChild.textContent, ' Live');
    assert.equal(badge.textWrites, 1, 'identical presence packets never re-announce');
});

test('a real state change repaints the badge once', () => {
    const badge = stubBadge();
    const root = stubRoot(badge);

    updateConnectionState(root, 'live');
    updateConnectionState(root, 'reconnecting');
    assert.equal(badge.dataset.connection, 'reconnecting');
    assert.equal(badge.lastChild.textContent, ' Reconnecting…');
    assert.equal(badge.textWrites, 2);
    assert.equal(badge.iconClass, 'ph ph-arrows-clockwise plexiboard-connection-icon');

    updateConnectionState(root, 'offline');
    assert.equal(badge.dataset.connection, 'offline');
    assert.equal(badge.lastChild.textContent, ' Offline');
    assert.equal(badge.textWrites, 3);
    assert.equal(badge.iconClass, 'ph ph-wifi-slash plexiboard-connection-icon');
});

test('untrusted connection strings normalize and a missing badge is a no-op', () => {
    const badge = stubBadge();
    updateConnectionState(stubRoot(badge), '<script>');
    assert.equal(badge.dataset.connection, 'offline');
    assert.equal(badge.lastChild.textContent, ' Offline');
    assert.equal(badge.textWrites, 1);
    updateConnectionState({}, 'live');
    updateConnectionState(null, 'live');
});

test('the in-place updater still targets the persistent polite live badge', () => {
    const source = readFileSync(SOURCE_URL, 'utf8');
    assert.ok(source.includes("badge.setAttribute('aria-live', 'polite');"));
    assert.ok(source.includes("const badge = root?.querySelector?.('.plexiboard-connection');"));
    assert.ok(source.includes('Update an existing badge in place'));
    assert.match(source, /if \(lastChild && lastChild\.textContent !== label\) lastChild\.textContent = label;/);
});
