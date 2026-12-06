/**
 * Settings-card separation guard.
 *
 * .settings-card is the stacked surface used ~35x across settings.html and
 * the server settings UI. On the dark theme --bg-secondary (15%) sat only ~4
 * percentage points above --bg-primary (11%), so the card blended into the
 * page at ~1.1:1. With no border, stacked cards had no visible separation.
 *
 * Sibling .auth-card and the theme-next .settings-card override both use
 * `border: 1px solid var(--border)`. Pin the base rule to that same token so
 * stacked settings cards read as distinct surfaces on dark themes.
 *
 * Static string/scalar CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const cards = read('../../src/css/components/cards.css');
const variables = read('../../src/css/base/variables.css');
const next = read('../../src/css/themes/next.css');

/** Declaration block for an exact selector, with comments stripped. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

/** The shared hairline border used by sibling card surfaces. */
const BORDER = /border:\s*1px solid var\(--border\)\s*;/;

test('--border token exists as a theme-aware OKLCH colour', () => {
    assert.match(
        variables,
        /--border:\s*oklch\(\s*[\d.]+%\s/,
        'expected the existing shared border token to be defined',
    );
});

test('.settings-card declares the shared 1px border', () => {
    assert.match(
        blockFor(cards, '.settings-card'),
        BORDER,
        'settings cards need a visible edge to separate stacked cards on dark themes',
    );
});

test('.settings-card keeps its surface, radius, padding and stack gap', () => {
    const block = blockFor(cards, '.settings-card');
    assert.match(block, /background:\s*var\(--bg-secondary\)\s*;/);
    assert.match(block, /border-radius:\s*var\(--radius-lg\)\s*;/);
    assert.match(block, /padding:\s*var\(--space-lg\)\s*;/);
    assert.match(block, /margin-bottom:\s*20px\s*;/);
});

test('sibling .auth-card uses the same border weight', () => {
    assert.match(
        blockFor(cards, '.auth-card'),
        BORDER,
        'settings cards should match the existing card border weight',
    );
});

test('theme-next .settings-card override stays consistent with the base rule', () => {
    assert.match(
        blockFor(next, 'body.theme-next .settings-card'),
        BORDER,
        'theme-next already relied on this border; the base rule should agree',
    );
});

test('.danger-zone retains its error border when combined with .settings-card', () => {
    assert.match(
        blockFor(cards, '.danger-zone'),
        /border:\s*1px solid var\(--error\)\s*;/,
        'the later .danger-zone rule must still win the red border',
    );
});

/* ---- Approximate contrast, computed from the dark :root token values ---- */

/** OKLCH lightness (in %) to an approximate WCAG relative luminance. */
function lToY(percent) {
    const lStar = percent;
    return lStar <= 8 ? lStar / 1300 : ((lStar + 16) / 116) ** 3;
}

function contrast(y1, y2) {
    const hi = Math.max(y1, y2);
    const lo = Math.min(y1, y2);
    return (hi + 0.05) / (lo + 0.05);
}

function rootLightness(token) {
    const match = variables.match(new RegExp(`${token}:\\s*oklch\\(\\s*([\\d.]+)%`));
    assert.ok(match, `expected a dark :root lightness for ${token}`);
    return Number(match[1]);
}

test('border separates the card more than the card separates from the page (dark)', () => {
    const page = lToY(rootLightness('--bg-primary'));    // 11%
    const card = lToY(rootLightness('--bg-secondary'));  // 15%
    const border = lToY(rootLightness('--border'));      // 28%

    const cardVsPage = contrast(card, page);
    const borderVsCard = contrast(border, card);

    // The un-bordered card blended into the page (~1.1:1).
    assert.ok(cardVsPage < 1.2, `card/page contrast should be faint, got ${cardVsPage.toFixed(2)}:1`);
    // The added border is a visibly stronger edge (~1.5:1).
    assert.ok(borderVsCard > 1.4, `border/card contrast should be visible, got ${borderVsCard.toFixed(2)}:1`);
    assert.ok(
        borderVsCard > cardVsPage,
        'border must separate stacked cards better than the bare surface did',
    );
});
