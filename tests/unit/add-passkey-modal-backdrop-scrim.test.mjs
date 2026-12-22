/**
 * Add Passkey dialog backdrop scrim.
 *
 * showAddPasskeyModal() (src/js/settings/security/passkeys.js) just unhides
 * #add-passkey-modal, and #add-passkey-modal was the only static .modal root in
 * settings.html with no .modal-overlay child. Without the overlay there is no
 * scrim and no blur: the settings page behind the dialog stayed fully bright
 * and the dialog text lost contrast against it (settings/forms.js also wires
 * overlay-click dismissal to every .modal-overlay).
 *
 * Assert the markup now carries the shared scrim and that the scrim rule
 * actually paints one below the dialog. Scalar / attribute assertions only --
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const html = read('../../src/settings.html');
const passkeysJs = read('../../src/js/settings/security/passkeys.js');
const css = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('../../src/css/base/variables.css');

/** Brace-balanced declaration body of the exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

test('Add Passkey modal renders the shared scrim before its content', () => {
    const start = html.indexOf('<div id="add-passkey-modal"');
    assert.ok(start >= 0, 'settings.html must define the Add Passkey dialog');
    const content = html.indexOf('<div class="modal-content">', start);
    assert.ok(content > start, 'Add Passkey dialog must have a modal-content child');
    const head = html.slice(start, content);
    assert.match(head, /<div class="modal-overlay"><\/div>/,
        'the dialog root must carry a .modal-overlay before .modal-content');
});

test('every static settings modal root starts with an overlay scrim', () => {
    const roots = [...html.matchAll(/<div id="([^"]+)" class="modal hidden"[^>]*>\s*(<div[^>]*>)/g)];
    assert.ok(roots.length >= 4, 'expected the settings modal roots to be present');
    for (const [, id, firstChild] of roots) {
        assert.match(firstChild, /class="modal-overlay"/,
            `#${id} must keep its .modal-overlay scrim as the first child`);
    }
});

test('scrim is a translucent, blurred layer under the dialog content', () => {
    const overlay = ruleBody(css, '.modal-overlay');
    const fill = /background:\s*rgb\(0,\s*0,\s*0,\s*([\d.]+)\)\s*;/.exec(overlay);
    assert.ok(fill, '.modal-overlay must paint an rgb() fill');
    const alpha = Number(fill[1]);
    assert.equal(alpha, 0.55, 'scrim stays the shared 55% black scrim');
    assert.ok(alpha > 0 && alpha < 1, 'scrim must be translucent, never clear or fully opaque');
    assert.match(overlay, /backdrop-filter:\s*blur\(4px\)\s*;/, 'scrim blurs the page behind it');
    assert.match(overlay, /-webkit-backdrop-filter:\s*blur\(4px\)\s*;/, 'WebKit prefix retained');
    assert.match(overlay, /z-index:\s*var\(--z-modal-backdrop\)\s*;/,
        'scrim uses the backdrop layer token');
});

test('backdrop layer token sits below the dialog layer token', () => {
    const backdrop = /--z-modal-backdrop:\s*(\d+)\s*;/.exec(tokens);
    const modal = /--z-modal:\s*(\d+)\s*;/.exec(tokens);
    assert.ok(backdrop && modal, 'both z-index tokens must be declared');
    assert.ok(Number(backdrop[1]) < Number(modal[1]),
        'the scrim must paint below .modal-content');
});

test('the opener reveals the dialog through the shared stack', () => {
    assert.match(passkeysJs, /openModal\('add-passkey-modal'\)/,
        'showAddPasskeyModal must open through the shared modal stack');
    assert.match(passkeysJs, /closeModal\('add-passkey-modal'\)/,
        'hideAddPasskeyModal must leave through the shared modal stack');
    assert.doesNotMatch(passkeysJs, /modal-overlay/,
        'the scrim comes from the markup, not from JS injection');
});
