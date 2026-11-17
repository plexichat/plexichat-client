import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    collaboratorColor,
    collaboratorName,
    createCursorLayer,
    hashId,
    renderPresenceChip,
} = await import('../../src/js/suite/apps/plexisum/local-viewer/collaborators.js');

test('collaborator colors and hashes are stable and id-specific', () => {
    assert.equal(hashId('user-42'), hashId('user-42'));
    assert.notEqual(hashId('user-42'), hashId('user-43'));
    assert.equal(collaboratorColor('user-42'), collaboratorColor('user-42'));
    assert.match(collaboratorColor('user-42'), /^hsl\(\d+ \d+% \d+%\)$/);
});

test('presence chips keep the full username and expose name/color in the a11y tree', () => {
    const longName = 'Alexandra-Weidenfeldt-Okonkwo';
    const chip = renderPresenceChip({ user_id: 42, username: longName }, window.document);
    assert.equal(chip.textContent, longName);
    assert.equal(chip.title, longName);
    assert.equal(chip.getAttribute('aria-label'), `${longName} is viewing this workbook`);
    assert.ok(!chip.textContent.includes('…'), 'names must not be cut at 12 characters');
    assert.equal(chip.style.getPropertyValue('--collaborator-color'), collaboratorColor(42));
    assert.equal(chip.querySelector('.plexisum-presence-dot').getAttribute('aria-hidden'), 'true');
    assert.equal(collaboratorName({ user_id: 42 }), 'user-42');
});

test('cursor layer shows a named, colored badge at the edited cell', () => {
    const host = window.document.createElement('div');
    window.document.body.appendChild(host);
    const layer = createCursorLayer(host, window.document);
    assert.equal(host.querySelector('.plexisum-collab-cursors'), layer);

    const badge = layer.show({
        userId: 42,
        name: 'Alexandra-Weidenfeldt-Okonkwo',
        row: 3,
        column: 2,
    });
    assert.equal(badge.dataset.userId, '42');
    assert.equal(badge.querySelector('.plexisum-collab-cursor-name').textContent, 'Alexandra-Weidenfeldt-Okonkwo');
    assert.equal(badge.querySelector('.plexisum-collab-cursor-cell').textContent, 'C4');
    assert.equal(badge.style.getPropertyValue('--collaborator-color'), collaboratorColor(42));
    assert.equal(layer.getAttribute('aria-hidden'), 'true');
    layer.clear();
});

test('showing the same collaborator again replaces the previous badge', () => {
    const host = window.document.createElement('div');
    window.document.body.appendChild(host);
    const layer = createCursorLayer(host, window.document);
    layer.show({ userId: 7, name: 'Bo', row: 0, column: 0 });
    layer.show({ userId: 7, name: 'Bo', row: 4, column: 1, address: 'B5' });
    assert.equal(layer.badges.size, 1);
    assert.equal(layer.badges.get('7').querySelector('.plexisum-collab-cursor-cell').textContent, 'B5');
    layer.hide(7);
    assert.equal(layer.badges.size, 0);
    layer.clear();
});
