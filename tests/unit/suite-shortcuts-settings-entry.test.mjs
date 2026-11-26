import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.resolve(here, '../../src/suite.html'), 'utf8');
const shell = fs.readFileSync(path.resolve(here, '../../src/js/suite/shell.js'), 'utf8');

function settingsMenu() {
    const start = html.indexOf('id="suite-settings-menu"');
    assert.equal(start > -1, true, 'settings menu exists');
    const endMarker = 'Back to Chat</a>';
    const end = html.indexOf(endMarker, start);
    assert.equal(end > -1, true, 'settings menu terminator exists');
    return html.slice(start, end + endMarker.length);
}

function ribbonBody() {
    const start = shell.indexOf('function wireRibbon()');
    assert.equal(start > -1, true, 'wireRibbon exists');
    const end = shell.indexOf('\n}', start);
    assert.equal(end > -1, true, 'wireRibbon terminator exists');
    return shell.slice(start, end);
}

test('settings menu exposes a keyboard-shortcuts help entry', () => {
    const menu = settingsMenu();
    assert.equal(/data-suite-command="shortcuts"/.test(menu), true,
        'settings menu must wire an item to the shortcuts command');
    assert.equal(/keyboard shortcuts/i.test(menu), true,
        'settings menu item must be labelled as keyboard shortcuts');
    assert.equal(/role="menuitem"/.test(menu), true,
        'settings menu entry must keep menuitem semantics');
});

test('ribbon command handler opens the shortcut overlay for the settings entry', () => {
    const body = ribbonBody();
    assert.equal(/shortcuts\s*:/.test(body), true,
        'wireRibbon must handle the shortcuts command');
    assert.equal(/shortcutOverlay\?\.open\(\)/.test(body), true,
        'the shortcuts command must open the help overlay');
});
