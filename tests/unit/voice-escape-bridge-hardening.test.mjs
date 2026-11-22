import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

// The voice context menu and participant list used to build their markup with
// innerHTML templates that interpolated a server-controlled display name and a
// signalling-controlled peer id through the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges. Those bridges are installed only as a side
// effect of importing the UI barrel, so they are absent under alternate load
// orders / standalone entries (throwing or emitting raw strings), and another
// page script can clobber them to an identity function (stored XSS / attribute
// injection). Both render paths now use textContent/dataset, which treat the
// values strictly as data and need no bridge at all.
//
// These tests deliberately clobber (or remove) the bridges before rendering so
// they fail against the old template-based implementation.

const HOSTILE_NAME = '<img src=x onerror="window.__voicePwned=1">';
const HOSTILE_PEER = 'p" onmouseover="window.__voicePwned=1';

function bootVoice(bridges = 'clobbered') {
    const window = new Window({ url: 'https://plexichat.example' });
    // Bare globals referenced by the eval'd classic script.
    window.getAvatarColor = () => '#5865f2';
    window.AppState = {
        currentUser: { id: '7', username: HOSTILE_NAME },
        ws: null,
    };
    if (bridges === 'clobbered') {
        window.escapeHtml = (v) => String(v);
        window.escapeAttribute = (v) => String(v);
    } else {
        delete window.escapeHtml;
        delete window.escapeAttribute;
    }
    window.eval(voiceSource());
    return { vm: window.VoiceManager, window };
}

function menuEvent() {
    return { preventDefault() {}, clientX: 10, clientY: 20 };
}

test('server username cannot inject markup into the participant context menu', () => {
    const { vm, window } = bootVoice();
    assert.equal(window.escapeHtml(HOSTILE_NAME), HOSTILE_NAME, 'bridge really is clobbered');

    vm._showParticipantContextMenu(menuEvent(), 'local');

    const menu = window.document.getElementById('voice-context-menu');
    assert.ok(menu, 'menu rendered despite the clobbered bridges');
    assert.equal(window.__voicePwned, undefined, 'no injected handler ran');
    assert.equal(menu.querySelector('img'), null, 'no img element was parsed');
    assert.equal(
        menu.querySelector('[data-action="mute"]').textContent,
        `Mute @${HOSTILE_NAME}`,
        'the hostile name survives as inert text',
    );
});

test('signalling peer id cannot break out of the volume slider attribute', () => {
    const { vm, window } = bootVoice();

    vm._showParticipantContextMenu(menuEvent(), HOSTILE_PEER);

    const slider = window.document.querySelector('.voice-volume-slider');
    assert.ok(slider, 'slider rendered');
    assert.equal(slider.getAttribute('onmouseover'), null, 'no attribute injection');
    assert.equal(slider.dataset.peer, HOSTILE_PEER, 'the id is kept verbatim as data');
    assert.equal(window.__voicePwned, undefined);
});

test('the context menu renders when the escape bridges are absent entirely', () => {
    const { vm, window } = bootVoice('absent');
    assert.equal(typeof window.escapeHtml, 'undefined');
    assert.equal(typeof window.escapeAttribute, 'undefined');

    vm._showParticipantContextMenu(menuEvent(), 'local');

    const menu = window.document.getElementById('voice-context-menu');
    assert.ok(menu, 'rendering must not depend on a UI-barrel side effect');
    assert.equal(menu.querySelector('img'), null);
    assert.match(menu.querySelector('[data-action="mute"]').textContent, /<img src=x/);
});

test('the participant list writes the username as text, not markup', () => {
    const { vm, window } = bootVoice();
    const container = window.document.createElement('div');
    container.id = 'voice-participants';
    window.document.body.appendChild(container);
    vm.currentChannelId = 'chan-1';

    vm._updateVoiceParticipants();

    const nameEl = container.querySelector('.voice-participant-name');
    assert.ok(nameEl, 'local participant row rendered');
    assert.equal(window.__voicePwned, undefined);
    assert.equal(nameEl.querySelector('img'), null, 'no img element was parsed');
    assert.equal(nameEl.textContent, HOSTILE_NAME, 'the hostile name survives as inert text');
});
