// WCAG 4.1.2 regression: the user-panel self mute/deafen toggles mirrored
// their state into aria-pressed/aria-label but never announced it. A screen
// reader with focus kept on the button heard nothing when the user muted,
// unmuted, deafened or undeafened themselves. One persistent polite region now
// carries those four messages, deduped so repeated state-change frames cannot
// flood assistive tech.
// Plain stubs + scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceSelfStateAnnouncer } from '../../src/js/voice/self-state-announcer.js';

function makeRegion() {
    return {
        textContent: '',
        attrs: Object.create(null),
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
        },
    };
}

test('announcer maps each real state change to one polite message', () => {
    const region = makeRegion();
    const announcer = createVoiceSelfStateAnnouncer(region);

    assert.equal(announcer.noteState(false, false), false, 'initial sync is silent');
    assert.equal(region.textContent, '', 'no announcement on load');

    assert.equal(announcer.noteState(true, false), true, 'mute is a change');
    assert.equal(region.textContent, 'Muted');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');

    assert.equal(announcer.noteState(true, false), false, 'redundant frame writes nothing');
    assert.equal(region.textContent, 'Muted', 'no flood on repeated state');

    assert.equal(announcer.noteState(false, false), true);
    assert.equal(region.textContent, 'Unmuted');

    assert.equal(announcer.noteState(true, true), true, 'deafening wins over its implied mute');
    assert.equal(region.textContent, 'Deafened');

    assert.equal(announcer.noteState(true, false), true);
    assert.equal(region.textContent, 'Undeafened');

    assert.equal(announcer.noteState(true, false), false, 'repeat is still silent');
    assert.equal(region.textContent, 'Undeafened');
});

// Plain-stub wiring check (no happy-dom).
const region = {
    id: '', className: '', textContent: '',
    attrs: Object.create(null),
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
};
const icon = { className: '' };
function makeButton(id) {
    const btn = {
        id, title: '', attrs: Object.create(null), listeners: Object.create(null),
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) { return this.attrs[name] ?? null; },
        querySelector() { return icon; },
        addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
        dispatch(type, ev = {}) { (this.listeners[type] || []).forEach((fn) => fn(ev)); },
        focus() {},
        classList: null,
    };
    btn.classList = { toggle(name, force) { btn.attrs['class:' + name] = String(!!force); } };
    return btn;
}
const mic = makeButton('mic-btn');
const deafen = makeButton('deafen-btn');
const buttons = { 'mic-btn': mic, 'deafen-btn': deafen };
const windowListeners = Object.create(null);
const vm = {
    isMuted: false,
    isDeafened: false,
    _pttMode: false,
    toggleMute() { this.isMuted = !this.isMuted; },
    toggleDeafen() {
        this.isDeafened = !this.isDeafened;
        if (this.isDeafened && !this.isMuted) this.isMuted = true;
    },
};

globalThis.document = {
    getElementById(id) {
        if (id === 'voice-self-state-live-region') return region.id ? region : null;
        return buttons[id] || null;
    },
    createElement() {
        region.attrs = Object.create(null);
        return region;
    },
    body: { appendChild() {} },
    addEventListener() {},
};
globalThis.window = {
    VoiceManager: vm,
    addEventListener(type, fn) { (windowListeners[type] ||= []).push(fn); },
};

const { wireVoiceControls } = await import('../../src/js/features/voice/controls.js');
wireVoiceControls();

const stateChanged = () => (windowListeners['voice-state-changed'] || []).forEach((fn) => fn({}));

test('wired mic/deafen buttons announce state through the polite region', () => {
    assert.equal(region.id, 'voice-self-state-live-region');
    assert.equal(region.textContent, '', 'wiring establishes a silent baseline');
    assert.equal(mic.getAttribute('aria-pressed'), 'false');

    mic.dispatch('click');
    assert.equal(region.textContent, 'Muted');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(mic.getAttribute('aria-pressed'), 'true');

    stateChanged();
    assert.equal(region.textContent, 'Muted', 'a repeated state event does not re-announce');

    mic.dispatch('click');
    assert.equal(region.textContent, 'Unmuted');
    assert.equal(mic.getAttribute('aria-pressed'), 'false');

    deafen.dispatch('click');
    assert.equal(region.textContent, 'Deafened');
    assert.equal(deafen.getAttribute('aria-pressed'), 'true');

    deafen.dispatch('click');
    assert.equal(region.textContent, 'Undeafened');
    assert.equal(deafen.getAttribute('aria-pressed'), 'false');
});
