// A11y regression: the active-Joins header chip (.Join-header-icon, cursor:
// pointer in join.css) opened the Join panel through a click handler on a bare
// <div>. Keyboard and screen-reader users had no way to activate it. It is now
// a labelled button tab stop; Enter/Space call the exact same showJoinPanel
// path as a pointer click, and the panel returns focus to its opener on close.
// Assertions are scalar (attribute strings, call counts, focus identity) — no
// DOM deep diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const SRC = new URL('../../src/js/join.js', import.meta.url);

test('Join header chip source exposes labelled keyboard button and focus restore', async () => {
    const source = await readFile(SRC, 'utf8');
    const start = source.indexOf('addJoinHeaderIcon() {');
    const end = source.indexOf('showJoinPanel() {', start);
    assert.ok(start >= 0 && end > start, 'header chip builder block is present');
    const block = source.slice(start, end);
    assert.match(block, /setAttribute\(\s*['"]role['"]\s*,\s*['"]button['"]\s*\)/, 'chip exposes button semantics');
    assert.match(block, /setAttribute\(\s*['"]tabindex['"]\s*,\s*['"]0['"]\)/, 'chip is a keyboard tab stop');
    assert.match(block, /setAttribute\(\s*['"]aria-label['"]/, 'chip has an accessible name');
    assert.match(block, /addEventListener\(\s*['"]keydown['"]/, 'chip handles keydown');
    assert.match(block, /event\.key\s*!==\s*['"]Enter['"]/, 'Enter is accepted');
    assert.match(block, /event\.key\s*!==\s*['"] ['"]/, 'Space is accepted');
    assert.match(block, /const openJoinPanel = \(\) => this\.showJoinPanel\(\);/, 'one shared activation path');
    assert.match(block, /addEventListener\(\s*['"]click['"]\s*,\s*openJoinPanel\)/, 'click uses shared path');
    assert.match(block, /openJoinPanel\(\);/, 'key path uses shared path');

    const panelStart = end;
    const panelBlock = source.slice(panelStart, source.indexOf('showCreateJoinDialog() {', panelStart));
    assert.match(panelBlock, /const closePanel = \(\) => \{/, 'panel has a single close path');
    assert.match(panelBlock, /returnFocus\.focus\(\)/, 'close restores focus to opener');
    assert.match(panelBlock, /\.modal-backdrop'\)\.addEventListener\('click', closePanel\)/, 'backdrop close restores focus');
    assert.match(panelBlock, /\.modal-close'\)\.addEventListener\('click', closePanel\)/, 'close button restores focus');
});

test('Enter and Space open the Join panel like a click, and close restores focus', async () => {
    const window = new Window({ url: 'https://localhost/' });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.PlexiAPI = { request: async () => ({ Joins: [] }) };

    const { PlexiJoin } = await import('../../src/js/join.js');

    try {
        const header = document.createElement('div');
        header.className = 'app-header';
        document.body.appendChild(header);

        const realShow = PlexiJoin.showJoinPanel;
        const opened = [];
        PlexiJoin.showJoinPanel = function () { opened.push('open'); };

        PlexiJoin.addJoinHeaderIcon();
        const icon = header.querySelector('.Join-header-icon');
        assert.ok(icon, 'header chip is rendered');
        assert.equal(icon.getAttribute('role'), 'button');
        assert.equal(icon.getAttribute('tabindex'), '0');
        assert.ok(icon.getAttribute('aria-label'), 'chip has an accessible name');

        for (const key of ['Enter', ' ']) {
            opened.length = 0;
            icon.focus();
            icon.dispatchEvent(new window.KeyboardEvent('keydown', {
                key, bubbles: true, cancelable: true,
            }));
            assert.deepEqual(opened, ['open'], key + ' opens the panel like a click');
            assert.equal(document.activeElement, icon,
                key + ' leaves focus on the persistent opener');
        }
        opened.length = 0;
        icon.click();
        assert.deepEqual(opened, ['open'], 'click opens the panel');

        // Real open/close path: keyboard activation must not strand focus.
        PlexiJoin.showJoinPanel = realShow;
        icon.focus();
        icon.dispatchEvent(new window.KeyboardEvent('keydown', {
            key: 'Enter', bubbles: true, cancelable: true,
        }));
        const panel = document.querySelector('.Join-panel');
        assert.ok(panel, 'Enter opens a real Join panel');
        panel.querySelector('.modal-close').click();
        assert.equal(document.querySelector('.Join-panel'), null, 'panel is dismissed');
        assert.equal(document.activeElement, icon, 'focus returns to the header chip');
    } finally {
        delete globalThis.PlexiAPI;
        delete globalThis.window;
        delete globalThis.document;
    }
});
