/**
 * Known-devices scrollbar-gutter guard.
 *
 * `#devices-list.sessions-list` is the windowed Known Devices viewport on
 * Settings > Sessions: `max-height: 60vh; overflow-y: auto` with no
 * horizontal padding of its own. Every device row is a full-width
 * `.session-item` flex row whose `.device-actions` group (Rename / Forget)
 * is pinned to the right edge (`flex-shrink: 0`), and the app paints a
 * global 6px WebKit scrollbar (`utilities/effects.css`).
 *
 * Without a reserved gutter that 6px bar either overlaps the right edge of
 * the action group on overlay-scrollbar platforms or pops in on the first
 * overflowing device and shifts every row 6px on classic-scrollbar
 * platforms. `scrollbar-gutter: stable` reserves it permanently.
 *
 * Reads stylesheets as text and asserts scalar/string facts only -- no DOM,
 * no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settingsCss = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const cardsCss = readFileSync(
    new URL('../../src/css/components/cards.css', import.meta.url),
    'utf8',
);
const effectsCss = readFileSync(
    new URL('../../src/css/utilities/effects.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (comments stripped). */
function ruleFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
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

const list = ruleFor(settingsCss, '#devices-list.sessions-list');
const row = ruleFor(cardsCss, '.session-item');
const actions = ruleFor(settingsCss, '.device-actions');
const globalBar = ruleFor(effectsCss, 'body ::-webkit-scrollbar');

test('devices list is a height-bounded vertical scroll viewport', () => {
    assert.match(list, /max-height:\s*60vh\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
});

test('device rows end in a right-aligned, shrink-proof action group', () => {
    assert.match(row, /display:\s*flex\s*;/);
    assert.match(row, /justify-content:\s*space-between\s*;/);
    assert.match(actions, /flex-shrink:\s*0\s*;/);
});

test('the list has no horizontal padding of its own at the scrollbar edge', () => {
    assert.doesNotMatch(list, /(?:^|;)\s*padding(?:-[a-z]+)?\s*:/);
});

test('the global scrollbar the list inherits is 6px', () => {
    assert.match(globalBar, /width:\s*6px\s*;/);
    assert.match(globalBar, /height:\s*6px\s*;/);
});

test('the devices list reserves a stable scrollbar gutter', () => {
    assert.match(
        list,
        /scrollbar-gutter:\s*stable\s*;/,
        '#devices-list.sessions-list must declare "scrollbar-gutter: stable" ' +
        'so the global 6px scrollbar never overlaps the right-edge device ' +
        'actions or shifts every row when it appears',
    );
});

test('the fix is gutter-only: cap, scrolling and row geometry stay intact', () => {
    assert.match(list, /max-height:\s*60vh\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.doesNotMatch(list, /(?:^|;)\s*(?:width|height|padding|margin)\s*:/);
});
