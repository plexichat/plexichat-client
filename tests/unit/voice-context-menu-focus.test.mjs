// Usability/a11y regression: the voice participant context menu advertises
// role="menu", but opening it left focus wherever it was (typically on the
// participant that was right-clicked). Keyboard and screen-reader users then
// had no way to reach the Mute / Volume / Profile items without tabbing through
// the rest of the document. As with any ARIA menu, focus must move to the first
// menu item when the menu opens.
//
// Assertions are deliberately scalar (focus identity, role names) so the test
// never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    window.getAvatarColor = () => '#5865f2';
    window.AppState = { currentUser: { id: '7', username: 'You' }, ws: null };
    window.eval(voiceSource());
    return { vm: window.VoiceManager, window };
}

function menuEvent() {
    return { preventDefault() {}, clientX: 10, clientY: 20 };
}

test('opening the participant context menu moves focus to its first menuitem', () => {
    const { vm, window } = bootVoice();
    const doc = window.document;

    vm._showParticipantContextMenu(menuEvent(), 'peer-1');

    const menu = doc.getElementById('voice-context-menu');
    assert.ok(menu, 'context menu exists');
    assert.equal(menu.getAttribute('role'), 'menu');

    const firstItem = menu.querySelector('[role="menuitem"]');
    assert.ok(firstItem, 'menu exposes a menuitem');
    assert.equal(doc.activeElement === firstItem, true,
        'focus must move to the first menu item when the menu opens');
});
