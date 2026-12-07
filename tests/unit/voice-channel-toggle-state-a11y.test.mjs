// A11Y regression for the sidebar voice-channel join/leave toggle. The row is
// a `role="button"` that joins when idle and leaves when connected, but its
// accessible name was static in the renderer ("voice channel <name>") and it
// exposed no aria-pressed. _updateVoiceUI() painted a connected/joining colour
// on the row while screen readers still announced the unchanged label, so the
// toggle's state was invisible to them. Scalar/attribute assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function row(document, id, name) {
    const el = document.createElement('div');
    el.className = 'channel-item voice-channel';
    el.dataset.channelId = id;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `voice channel ${name}`);
    document.body.appendChild(el);
    return el;
}

function boot() {
    const window = new Window({ url: 'https://chat.example.com' });
    window.AppState = {
        currentUser: { id: '7' },
        ws: null,
        channels: {},
        currentServer: null,
    };
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);
    const general = row(window.document, '99', 'General');
    const random = row(window.document, '88', 'Random');
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm._setupVoiceUI();
    return { vm, general, random };
}

test('idle voice-channel rows expose a constant name and unpressed toggle', () => {
    const { vm, general, random } = boot();
    vm.currentChannelId = null;
    vm._joinInProgress = false;
    vm._joiningChannelId = null;
    vm._updateVoiceUI();

    for (const el of [general, random]) {
        assert.equal(el.getAttribute('aria-pressed'), 'false', 'idle toggle must be unpressed');
    }
    assert.equal(general.getAttribute('aria-label'), 'voice channel General');
    assert.equal(random.getAttribute('aria-label'), 'voice channel Random');
});

test('connected row announces its state and pressed toggle; others stay idle', () => {
    const { vm, general, random } = boot();
    vm.currentChannelId = '99';
    vm._joinInProgress = false;
    vm._joiningChannelId = null;
    vm._updateVoiceUI();

    assert.equal(general.getAttribute('aria-pressed'), 'true', 'connected toggle must be pressed');
    assert.equal(general.getAttribute('aria-label'), 'voice channel General, connected');
    assert.equal(general.classList.contains('connected'), true);
    assert.equal(random.getAttribute('aria-pressed'), 'false');
    assert.equal(random.getAttribute('aria-label'), 'voice channel Random');
});

test('in-flight join announces joining without claiming a connected toggle', () => {
    const { vm, general, random } = boot();
    vm.currentChannelId = null;
    vm._joinInProgress = true;
    vm._joiningChannelId = '88';
    vm._updateVoiceUI();

    assert.equal(general.getAttribute('aria-pressed'), 'false');
    assert.equal(general.getAttribute('aria-label'), 'voice channel General');
    assert.equal(random.getAttribute('aria-pressed'), 'false', 'joining is not yet connected');
    assert.equal(random.getAttribute('aria-label'), 'voice channel Random, joining');
    assert.equal(random.classList.contains('joining'), true);
});

test('leaving clears the state suffix without stacking it on re-join', () => {
    const { vm, general } = boot();
    vm.currentChannelId = '99';
    vm._updateVoiceUI();
    assert.equal(general.getAttribute('aria-label'), 'voice channel General, connected');

    vm.currentChannelId = null;
    vm._joinInProgress = false;
    vm._joiningChannelId = null;
    vm._updateVoiceUI();
    assert.equal(general.getAttribute('aria-label'), 'voice channel General', 'left state must drop suffix');
    assert.equal(general.getAttribute('aria-pressed'), 'false');

    vm.currentChannelId = '99';
    vm._updateVoiceUI();
    assert.equal(general.getAttribute('aria-label'), 'voice channel General, connected',
        're-join must not stack a second suffix');
});
