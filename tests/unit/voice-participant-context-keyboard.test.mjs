// Usability/a11y regression: the voice participant strip's actions menu (Mute /
// Adjust Volume / View Profile) was reachable only with a right-click. A remote
// participant row had role="listitem" but no tabindex, no aria-haspopup and only
// a `contextmenu` listener, so keyboard and screen-reader users had no way to
// open the menu. A standard invocation (the ContextMenu key / Shift+F10) on a
// focusable row must open the menu anchored to that row instead of at 0,0.
//
// Assertions are deliberately scalar (attribute strings, style strings, focus
// identity) so the test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    window.getAvatarColor = () => '#5865f2';
    window.AppState = {
        currentUser: { id: '7', username: 'You' },
        ws: null,
        channels: {},
    };

    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);

    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm.remoteStreams.set('peer-1', {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();

    const container = window.document.getElementById('voice-participants');
    const row = container.querySelector('[data-voice-user="peer-1"]');
    assert.ok(row, 'a remote participant row rendered');
    row.getBoundingClientRect = () => ({
        left: 300, top: 400, width: 200, height: 44,
        right: 500, bottom: 444,
    });
    return { vm, window, row };
}

function key(target, init) {
    target.dispatchEvent(new target.ownerDocument.defaultView.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

function openedMenu(window) {
    const menu = window.document.getElementById('voice-context-menu');
    assert.ok(menu, 'the participant context menu opened');
    assert.equal(menu.getAttribute('role'), 'menu');
    assert.equal(menu.style.left, '316px', 'menu anchored to the row (left + 16)');
    assert.equal(menu.style.top, '420px', 'menu anchored to the row (top + min(height,20))');
    assert.equal(menu.querySelector('[role="menuitem"]') !== null, true,
        'the opened menu exposes actionable items');
    return menu;
}

test('a participant row is a labelled popup trigger', () => {
    const { row } = bootVoice();
    assert.equal(row.getAttribute('tabindex'), '0',
        'the row (menu trigger) is keyboard focusable');
    assert.equal(row.getAttribute('aria-haspopup'), 'menu',
        'the row advertises that it opens a menu');
});

test('the ContextMenu key opens the participant menu anchored to the row', () => {
    const { window, row } = bootVoice();
    row.focus();

    key(row, { key: 'ContextMenu' });

    openedMenu(window);
});

test('Shift+F10 also opens the participant menu anchored to the row', () => {
    const { window, row } = bootVoice();
    row.focus();

    key(row, { key: 'F10', shiftKey: true });

    openedMenu(window);
});
