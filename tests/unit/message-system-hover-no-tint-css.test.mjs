/**
 * System event rows (`.message.message-system`, role="note") are centred,
 * non-interactive notes — no author avatar, no hover actions. messages.css
 * explicitly resets their hover/focus-within surface to `background: transparent`.
 *
 * In the sole (Next) layout, `body.theme-next .message:hover` declares
 * `background: var(--bg-hover)` at (0,3,1) and is loaded after messages.css,
 * while the base reset `.message-system:hover` is only (0,2,0). Every hovered
 * join / leave / rename note therefore picked up the full author-row hover
 * tint. Scoping the reset to `body.theme-next .message.message-system:hover`
 * (0,4,1) restores the flat, tint-free system row without touching author rows.
 *
 * Scalar CSS-text/specificity assertions only — no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const NEXT = readFileSync(new URL('../../src/css/themes/next.css', import.meta.url), 'utf8');
const BASE = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');

/** Declaration body of the rule containing `selector` (handles selector lists). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(selector);
    assert.notEqual(at, -1, `missing selector: ${selector}`);
    const open = plain.indexOf('{', at);
    assert.notEqual(open, -1, `no rule body after: ${selector}`);
    assert.equal(plain.slice(at, open).includes('}'), false, `selector ${selector} is not part of a rule body`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

/** (id, class-like, element) specificity for the flat selectors used here. */
function specificity(selector) {
    const ids = (selector.match(/#[\w-]+/g) || []).length;
    const classLike = (selector.match(/\.[\w-]+/g) || []).length
        + (selector.match(/:(?!:)[\w-]+/g) || []).length
        + (selector.match(/\[[^\]]+\]/g) || []).length;
    const bare = selector
        .replace(/#[\w-]+/g, ' ')
        .replace(/\.[\w-]+/g, ' ')
        .replace(/:(?!:)[\w-]+/g, ' ')
        .replace(/\[[^\]]+\]/g, ' ');
    const elements = (bare.match(/[a-zA-Z][\w-]*/g) || []).length;
    return [ids, classLike, elements];
}

function outranks(a, b) {
    for (let i = 0; i < 3; i += 1) {
        if (a[i] !== b[i]) return a[i] > b[i];
    }
    return false;
}

const AUTHOR_HOVER = 'body.theme-next .message:hover';
const SYSTEM_HOVER = 'body.theme-next .message.message-system:hover';
const SYSTEM_FOCUS = 'body.theme-next .message.message-system:focus-within';

test('Next theme still tints hovered author rows (non-vacuity)', () => {
    assert.match(
        blockFor(NEXT, AUTHOR_HOVER),
        /background:\s*var\(--bg-hover\)\s*;/,
        'the conflicting author-row hover rule must really exist',
    );
});

test('base CSS keeps system rows tint-free on hover and focus-within', () => {
    assert.match(BASE, /\.message-system\s*\{[^}]*justify-content:\s*center/);
    const reset = /\.message-system:hover,\s*\.message-system:focus-within\s*\{([^}]*)\}/.exec(BASE);
    assert.ok(reset, 'expected the base system-row hover/focus-within reset');
    assert.match(reset[1], /background:\s*transparent\s*;/, 'base reset paints no tint');
});

test('Next theme scopes the system-row reset above the author-row hover rule', () => {
    const author = specificity(AUTHOR_HOVER);
    for (const sel of [SYSTEM_HOVER, SYSTEM_FOCUS]) {
        assert.match(
            blockFor(NEXT, sel),
            /background:\s*transparent\s*;/,
            `${sel} must keep system rows tint-free`,
        );
        const own = specificity(sel);
        assert.ok(
            outranks(own, author),
            `${sel} ${JSON.stringify(own)} must outrank ${AUTHOR_HOVER} ${JSON.stringify(author)}`,
        );
    }
});

test('the scoped reset uses no hard-coded colour', () => {
    for (const sel of [SYSTEM_HOVER, SYSTEM_FOCUS]) {
        assert.doesNotMatch(
            blockFor(NEXT, sel),
            /#[0-9a-fA-F]{3,8}\b|oklch\(|\brgb\(/i,
            `${sel} stays token/keyword-only`,
        );
    }
});
