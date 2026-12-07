/**
 * Regression: the Plexiscribe comments panel is appended to <body> by
 * renderComments() (annotations.js), so its z-index competes at the root
 * against the editor modal (#plexiscribe-modal.modal, var(--z-modal) =
 * 1000). It was a bare `z-index: 999` -- one step UNDER the modal -- so
 * the panel painted beneath the editor backdrop and its scrim, unreadable
 * and unclickable, while its sibling body-appended panels (history,
 * popovers, table menu) all escape far above the modal layer. The panel
 * now sits at calc(var(--z-modal) + 10): above the modal, still below
 * --z-context-menu so menus launched from it win. Scalar/token
 * assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscribe/annotations.js', import.meta.url),
    'utf8',
);
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const modals = readFileSync(
    new URL('../../src/css/components/modals.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        const open = source.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) return source.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found`);
}

function tokenZ(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*(\\d+)\\s*;`));
    assert.ok(match, `--${name} layer token is defined`);
    return Number(match[1]);
}

test('comments panel is body-appended, so it layers against the modal at the root', () => {
    assert.match(js, /panel\.className = "plexiscribe-comments-panel"/);
    assert.match(js, /document\.body\.appendChild\(panel\)/);
    // The editor it is opened from is a .modal at the --z-modal layer.
    assert.match(modals, /\.modal \{[^}]*z-index:\s*var\(--z-modal\)/s);
    assert.equal(tokenZ('z-modal'), 1000);
});

test('comments panel sits just above the modal layer, on the token', () => {
    const rule = ruleFor(css, '.plexiscribe-comments-panel');
    assert.match(rule, /position:\s*fixed/);
    assert.match(
        rule,
        /z-index:\s*calc\(var\(--z-modal,\s*1000\)\s*\+\s*10\)/,
        'panel layer is derived from the modal token, not a bare literal',
    );
    assert.doesNotMatch(rule, /z-index:\s*999\s*;/,
        'the old 999 painted the panel under the editor modal');

    const panelZ = tokenZ('z-modal') + 10;
    assert.ok(panelZ > tokenZ('z-modal'), 'panel clears the editor modal');
    assert.ok(panelZ < tokenZ('z-context-menu'),
        'panel stays below context menus launched from it');
});
