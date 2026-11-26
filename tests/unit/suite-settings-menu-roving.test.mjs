/**
 * Behavioural regression coverage for the suite settings menu's roving focus.
 *
 * Assertions are scalar (indices, tabindex strings, activeElement identity) —
 * no happy-dom DOM deep-diff. The menu links sit under a hidden container
 * until the menu opens, so they must not be reachable while collapsed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    createRovingFocus,
    isNavigable,
    setRovingTabindex,
} from '../../src/js/suite/shared/roving-tabindex.js';

function accountRow() {
    const window = new Window();
    const trigger = window.document.createElement('button');
    trigger.textContent = 'Settings';
    window.document.body.appendChild(trigger);

    const menu = window.document.createElement('div');
    menu.className = 'hidden';
    menu.setAttribute('role', 'menu');
    window.document.body.appendChild(menu);

    const links = ['Account settings', 'Sum', 'Scribe'].map((label) => {
        const link = window.document.createElement('a');
        link.setAttribute('role', 'menuitem');
        link.textContent = label;
        menu.appendChild(link);
        return link;
    });

    const chat = window.document.createElement('a');
    chat.textContent = 'Back to Chat';
    window.document.body.appendChild(chat);

    return { window, trigger, menu, links, chat };
}

function stops(items) {
    return items.reduce((n, item) => n + (item.getAttribute('tabindex') === '0' ? 1 : 0), 0);
}

test('links under a hidden menu are not navigable and hold no Tab stop', () => {
    const { trigger, menu, links } = accountRow();
    assert.equal(isNavigable(links[0]), false);
    assert.equal(isNavigable(links[1]), false);

    const active = setRovingTabindex([trigger, ...links], 0);
    assert.equal(active, 0);
    assert.equal(trigger.getAttribute('tabindex'), '0');
    assert.deepEqual(links.map((link) => link.getAttribute('tabindex')), ['-1', '-1', '-1']);
    assert.equal(stops([trigger, ...links]), 1);

    menu.classList.remove('hidden');
    assert.equal(isNavigable(links[0]), true, 'links become reachable once the menu opens');
    menu.setAttribute('aria-hidden', 'true');
    assert.equal(isNavigable(links[0]), false, 'aria-hidden ancestors hide descendants too');
});

test('arrow keys skip hidden menu links and wrap between visible controls', () => {
    const { window, trigger, links, chat } = accountRow();
    const items = [trigger, ...links, chat];
    const roving = createRovingFocus(items, { orientation: 'horizontal' });

    assert.equal(roving.getActiveIndex(), 0);
    roving.next();
    assert.equal(roving.getActiveIndex(), items.length - 1, 'skips the hidden menu to reach Chat');
    roving.next();
    assert.equal(roving.getActiveIndex(), 0, 'wrap stays on visible controls');
    assert.ok(window.document.activeElement === trigger);
    assert.equal(stops(items), 1);
});

test('opening the menu moves focus to the first visible item and arrows walk the menu', () => {
    const { window, menu, links } = accountRow();
    const items = [links[0], links[1], links[2]];
    const roving = createRovingFocus(items, { orientation: 'vertical' });
    menu.classList.remove('hidden');
    roving.refresh();
    roving.focusAt(0);

    assert.equal(roving.getActiveIndex(), 0);
    assert.ok(window.document.activeElement === links[0]);
    assert.equal(stops(items), 1);

    roving.next();
    assert.equal(roving.getActiveIndex(), 1);
    assert.ok(window.document.activeElement === links[1]);
    roving.previous();
    assert.equal(roving.getActiveIndex(), 0);
    assert.equal(stops(items), 1);
});
