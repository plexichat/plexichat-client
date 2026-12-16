import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const domainItems = read('src/js/suite/launcher/domain-items.js');
const homeView = read('src/js/suite/launcher/home-view.js');
const css = read('src/css/suite/launcher.css');

test('domain-items.js imports the open-tab helpers from the existing module', () => {
    assert.match(
        domainItems,
        /import\s*\{[^}]*\baddOpenInNewTab\b[^}]*\}\s*from\s*['"]\.\/open-tab\.js['"]/s,
        'addOpenInNewTab must be imported from ./open-tab.js',
    );
    assert.match(
        domainItems,
        /import\s*\{[^}]*\bbuildCardUrl\b[^}]*\}\s*from\s*['"]\.\/open-tab\.js['"]/s,
        'buildCardUrl must be imported from ./open-tab.js',
    );
});

test('open-tab actions are wired into all three card renderers', () => {
    // A single helper is defined and invoked from the Stash branch, the
    // generic/Sum branch, and the artifact card renderer.
    assert.equal(
        (domainItems.match(/function attachCardOpenInNewTab\b/g) || []).length,
        1,
        'the shared card open-tab helper should be defined once',
    );
    assert.equal(
        (domainItems.match(/^\s*attachCardOpenInNewTab\(card, appId, item\);/gm) || []).length,
        3,
        'the helper must be called from all three card renderers',
    );
    assert.match(domainItems, /url:\s*buildCardUrl\(\{\s*appId,\s*itemId:\s*item\?\.id\s*\}\)/,
        'the helper must build a deep link with the shared hash builder');
});

test('createStashCardMenu is made keyboard operable', () => {
    assert.match(
        homeView,
        /import\s*\{\s*makeMenuKeyboardOperable\s*\}\s*from\s*['"]\.\/keyboard-menu\.js['"]/,
        'makeMenuKeyboardOperable must be imported from ./keyboard-menu.js',
    );
    assert.equal(
        (homeView.match(/^\s*makeMenuKeyboardOperable\(\{\s*menu,\s*trigger,/gm) || []).length,
        1,
        'makeMenuKeyboardOperable must be wired to the menu and its trigger',
    );
    const menuFn = homeView.slice(
        homeView.indexOf('export function createStashCardMenu'),
        homeView.indexOf('export function ', homeView.indexOf('export function createStashCardMenu') + 1),
    );
    assert.match(menuFn, /makeMenuKeyboardOperable\(\{\s*menu,\s*trigger,/,
        'the keyboard wiring must live inside createStashCardMenu');
    assert.match(menuFn, /onOpen:\s*\(\)\s*=>\s*armStashCardMenuEntry\(entry\)/,
        'the keyboard open path arms the shared Back guard for this card menu');
    assert.match(menuFn, /onClose:\s*\(\)\s*=>\s*closeStashCardMenuEntry\(entry\)/,
        'the keyboard close path releases the shared Back guard through the funnel');
});

test('launcher.css styles the open-tab affordance', () => {
    assert.match(css, /\.plexisuite-open-tab\s*\{/, 'the open-tab anchor needs styling');
    assert.match(css, /\.plexistash-file-card\s*>\s*\.plexisuite-open-tab\s*\{/,
        'the Stash card variant must avoid the actions-menu corner');
});
