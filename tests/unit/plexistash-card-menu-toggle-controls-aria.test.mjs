// The PlexiStash per-card "More actions" toggle (createStashCardMenu in
// suite/launcher/home-view.js) painted aria-expanded and showed/hid the
// whole .plexistash-card-menu panel (role="menu") on every open/close path
// (pointer click, keyboard helper, Back dismissal), but never named that
// panel: the trigger carried no aria-controls and the menu had no id, so
// assistive tech announced a disclosure with no controlled target. Same
// shape as the workspace-header Export toggle fix (4276502b). Give each
// card menu a unique id and name the whole menu on its trigger from
// construction. Suite.html header toggles (app picker, settings menu, app
// switcher, rail toggle) already name their whole panels.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { createStashCardMenu } = await import('../../src/js/suite/launcher/home-view.js');

function build(item) {
    const wrap = createStashCardMenu(item, 'plexistash');
    return {
        wrap,
        trigger: wrap.querySelector('.plexistash-card-more'),
        menu: wrap.querySelector('.plexistash-card-menu'),
        items: wrap.querySelectorAll('.plexistash-card-menu-item'),
    };
}

test('card menu toggle names the whole menu panel it controls, from construction', () => {
    document.body.innerHTML = '';
    const { wrap, trigger, menu, items } = build({ id: 'a', title: 'Alpha' });
    document.body.appendChild(wrap);

    assert.equal(menu.getAttribute('role'), 'menu', 'controlled panel is the menu element');
    assert.match(menu.id, /^plexistash-card-menu-\d+$/, 'menu carries a stable card-menu id');
    assert.equal(trigger.getAttribute('aria-haspopup'), 'menu', 'trigger announces a menu popup');
    assert.equal(trigger.getAttribute('aria-controls'), menu.id,
        'trigger aria-controls names the whole menu panel, not an inner item');
    assert.equal(trigger.getAttribute('aria-controls').trim().split(/\s+/).length, 1,
        'aria-controls names exactly the one whole menu');
    assert.equal(trigger.getAttribute('aria-controls') === items[0].id, false,
        'trigger does not name only an inner menuitem');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'toggle starts collapsed');
    assert.equal(menu.hidden, true, 'menu starts hidden');

    trigger.click();
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'toggle paints open state');
    assert.equal(menu.hidden, false, 'whole menu is shown');
    assert.equal(trigger.getAttribute('aria-controls'), menu.id,
        'aria-controls still names the whole menu while open');

    trigger.click();
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'toggle paints closed state');
    assert.equal(trigger.getAttribute('aria-controls'), menu.id,
        'aria-controls still names the whole menu after close');
});

test('coexisting card menus get distinct ids and each toggle names only its own menu', () => {
    document.body.innerHTML = '';
    const first = build({ id: 'a', title: 'Alpha' });
    const second = build({ id: 'b', title: 'Beta' });
    document.body.append(first.wrap, second.wrap);

    assert.notEqual(first.menu.id, second.menu.id, 'menu ids are unique per card instance');
    assert.equal(first.trigger.getAttribute('aria-controls'), first.menu.id);
    assert.equal(second.trigger.getAttribute('aria-controls'), second.menu.id);
    assert.equal(document.getElementById(first.menu.id) === first.menu, true,
        'first toggle target resolves to its own menu element');
    assert.equal(document.getElementById(second.menu.id) === second.menu, true,
        'second toggle target resolves to its own menu element');
});
