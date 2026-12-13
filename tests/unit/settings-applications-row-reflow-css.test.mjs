/**
 * Applications settings row reflow guard.
 *
 * `#applications-list` renders each app as one `.application-card` flex row
 * (features/messages.css): a fixed 48px icon, two 16px gaps, a shrinkable
 * info column and a `flex-shrink: 0` action group holding Edit / Token /
 * Delete. At the 320px CSS width produced by 400% zoom the row's content box
 * is only ~204px, while the icon, both gaps and the non-shrinking buttons
 * alone need more than that: the info column collapsed to zero and the
 * buttons painted past the card, giving the settings pane a horizontal
 * scrollbar (WCAG 1.4.10). The mobile settings rule lets the row wrap so the
 * action group drops to its own line and stays right-aligned there.
 *
 * Scalar CSS/markup assertions only -- no DOM construction, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const settings = read('../../src/css/features/settings.css');
const messages = read('../../src/css/features/messages.css');
const renderer = read('../../src/js/settings/applications/index.js');
const html = read('../../src/settings.html');

/** Declaration block for an exact selector prelude (comments stripped). */
function ruleFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('the applications list really renders the fixed row that overflows', () => {
    assert.match(html, /id="applications-list"/, 'settings.html hosts the list');

    const card = ruleFor(messages, '.application-card');
    assert.match(card, /display:\s*flex\s*;/);
    assert.match(card, /gap:\s*16px\s*;/);
    assert.match(card, /padding:\s*16px\s*;/);

    const icon = ruleFor(messages, '.application-icon');
    assert.match(icon, /width:\s*48px\s*;/);
    assert.match(icon, /flex-shrink:\s*0\s*;/, 'the icon cannot give up width');

    const actions = ruleFor(messages, '.application-actions');
    assert.match(actions, /flex-shrink:\s*0\s*;/, 'the action group refuses to shrink');

    for (const hook of ['edit-app-btn', 'show-token-btn', 'delete-app-btn']) {
        assert.ok(renderer.includes(hook), `${hook} is part of the action group`);
    }
});

test('narrow settings rows wrap instead of painting past the card', () => {
    const card = ruleFor(
        settings,
        'body.settings-page.mobile-layout #applications-list .application-card',
    );
    assert.match(card, /flex-wrap:\s*wrap\s*;/);
});

test('the wrapped action group stays right-aligned on its own line', () => {
    const actions = ruleFor(
        settings,
        'body.settings-page.mobile-layout #applications-list .application-actions',
    );
    assert.match(actions, /margin-left:\s*auto\s*;/);
});

test('narrower rows cap the actions group so its buttons wrap inside it', () => {
    // Past the drop-to-own-line width: `flex-shrink: 0` sizes the group
    // to its max-content (Edit + Token + Delete on one line), so without
    // an internal wrap at card widths narrower than that triple the
    // nowrap `.btn` labels painted past the card. This is the same cap
    // `.bot-actions` / `.request-actions` carry in servers.css.
    // `justify-content: flex-end` (a no-op at max-content, where there
    // is no free space inside) keeps each internally wrapped button
    // right-aligned like the dropped mobile line.
    const actions = ruleFor(messages, '.application-actions');
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action group wraps its buttons under the cap');
    assert.match(actions, /max-width:\s*100%\s*;/, 'the action group can never exceed the card width');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'internally wrapped buttons stay right-aligned');
});

test('the reflow rules are mobile-scoped so wider viewports keep one row', () => {
    assert.doesNotMatch(ruleFor(messages, '.application-card'), /flex-wrap\s*:/);
    assert.equal(
        /\n#applications-list \.application-card\s*\{/.test(settings),
        false,
        'no unscoped applications card rule',
    );
    assert.equal(
        /\n#applications-list \.application-actions\s*\{/.test(settings),
        false,
        'no unscoped applications actions rule',
    );
});
