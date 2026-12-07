/**
 * WCAG 1.4.1 (Use of Color) regression for the shared status indicator.
 *
 * `.status-indicator` (components/cards.css) marks state only with an author
 * fill. join.js paints federated remote-member presence as a bare
 * `.status-indicator <presence>` dot on the avatar with no adjacent status
 * text, so colour was the sole cue there; `checking` additionally shared
 * idle's --warning fill and differed only by its pulse, which the
 * reduced-motion guard cancels. Each non-online state now carries a
 * surface-coloured shape glyph (::after), mirroring `.presence-dot`.
 *
 * Scalar stylesheet-text assertions only - no happy-dom / DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/cards.css', import.meta.url), 'utf8');
const joinJs = readFileSync(
    new URL('../../src/js/join.js', import.meta.url), 'utf8');

/** Declaration block following a selector (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in cards.css`);
    const open = css.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('context: join.js paints presence as a bare status-indicator dot', () => {
    assert.match(joinJs, /'status-indicator ' \+\s*String\(user\.presence/,
        'federated rows get a presence-suffixed dot with no adjacent text');
});

test('base dot is a positioning context and keeps its geometry', () => {
    const base = ruleFor('.status-indicator {');
    assert.match(base, /width:\s*12px\s*;/);
    assert.match(base, /height:\s*12px\s*;/);
    assert.match(base, /position:\s*relative\s*;/,
        '::after glyphs must anchor to the dot itself');
});

test('state fills keep their original theme tokens (no restyle)', () => {
    const expected = [
        ['.status-indicator.online', '--success'],
        ['.status-indicator.offline', '--error'],
        ['.status-indicator.checking', '--warning'],
        ['.status-indicator.idle', '--warning'],
        ['.status-indicator.dnd', '--error'],
        ['.status-indicator.invisible', '--text-muted'],
    ];
    for (const [selector, token] of expected) {
        assert.equal(ruleFor(`${selector} {`).includes(`var(${token})`), true,
            `${selector} still fills with ${token}`);
    }
});

test('the dot exposes a glyph layer for non-colour cues', () => {
    const body = ruleFor('.status-indicator::after');
    assert.equal(body.includes("content: '';"), true);
    assert.equal(body.includes('position: absolute;'), true);
    assert.equal(body.includes('inset: 0;'), true);
});

test('idle, dnd and checking add distinct shape cues', () => {
    assert.equal(ruleFor('.status-indicator.idle::after').includes('var(--bg-secondary)'), true,
        'idle needs a surface-coloured crescent notch');
    assert.equal(ruleFor('.status-indicator.dnd::after').includes('var(--bg-secondary)'), true,
        'dnd needs a surface-coloured bar');
    const checking = ruleFor('.status-indicator.checking::after');
    assert.equal(checking.includes('var(--bg-secondary)'), true);
    assert.match(checking, /inset:\s*0 50% 0 0\s*;/,
        'checking is a half-disc, distinct from idle even without its pulse');
});

test('offline and invisible are hollow rings, not solid discs', () => {
    const offline = ruleFor('.status-indicator.offline::after');
    assert.equal(offline.includes('var(--bg-secondary)'), true);
    assert.equal(offline.includes('box-shadow: inset 0 0 0 2px var(--error)'), true);
    const invisible = ruleFor('.status-indicator.invisible::after');
    assert.equal(invisible.includes('var(--bg-secondary)'), true);
    assert.equal(invisible.includes('box-shadow: inset 0 0 0 2px var(--text-muted)'), true);
});

test('online stays a plain filled circle (the reference shape)', () => {
    assert.equal(css.includes('.status-indicator.online::after'), false,
        'online is the baseline shape and must not carry a cut-out');
});
