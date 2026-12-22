/**
 * `.whiteboard-text-editor` theme-fill guard.
 *
 * The inline textarea that overlays the whiteboard stage hard-coded a
 * near-black fill (`rgb(12 12 18 / 0.9)`) while its ink is
 * `var(--text-primary)`. `--text-primary` flips to near-black in the light
 * theme, so dark ink on a near-black fill was unreadable there. The fill must
 * come from the elevated-surface token every theme re-declares, and the rule
 * must carry no hard-coded colour literal of any syntax.
 *
 * Scalar CSS assertions only - no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const SELECTOR = '.whiteboard-text-editor';
const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Declaration body of an exact selector (brace-balanced). */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS rule: ${selector}`);
}

/** Theme block for `[data-theme="..."]`, or :root when theme is null. */
function themeBlock(theme) {
    const marker = theme ? `[data-theme="${theme}"] {` : ':root {';
    const at = TOKENS.indexOf(marker);
    assert.notEqual(at, -1, `missing theme block: ${marker}`);
    const open = TOKENS.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < TOKENS.length; i += 1) {
        if (TOKENS[i] === '{') depth += 1;
        else if (TOKENS[i] === '}') {
            depth -= 1;
            if (depth === 0) return TOKENS.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced theme block: ${marker}`);
}

/** OKLCH lightness (0-100) of a token declared as a plain oklch() colour. */
function lightness(block, token) {
    const match = new RegExp(`${token}:\\s*oklch\\(\\s*([\\d.]+)%`).exec(block);
    assert.ok(match, `${token} must be a plain oklch() colour in this theme`);
    return Number(match[1]);
}

const body = ruleBody(CSS, SELECTOR);

test('text editor fill is the elevated-surface theme token', () => {
    assert.match(body, /background:\s*var\(--bg-elevated\)\s*;/,
        'fill must bind to --bg-elevated with no literal fallback');
    assert.doesNotMatch(body, /background:\s*[^;]*(?:#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\()/i,
        'the near-black fill literal is still present');
});

test('text editor rule carries no hard-coded colour literal', () => {
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, 'hex colour literal in the rule');
    assert.doesNotMatch(body, /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\(/i,
        'colour-function literal in the rule');
});

test('--bg-elevated is declared by :root and every theme', () => {
    assert.match(themeBlock(null), /--bg-elevated:\s*oklch\(/,
        ':root must declare --bg-elevated');
    for (const theme of THEMES) {
        assert.match(themeBlock(theme), /--bg-elevated:\s*oklch\(/,
            `theme ${theme} must declare --bg-elevated`);
    }
});

test('ink and fill flip together: dark theme light-on-dark, light theme dark-on-light', () => {
    const dark = themeBlock('dark');
    const light = themeBlock('light');
    assert.ok(lightness(dark, '--bg-elevated') < lightness(dark, '--text-primary'),
        'dark theme: elevated fill must be darker than the ink');
    assert.ok(lightness(light, '--bg-elevated') > lightness(light, '--text-primary'),
        'light theme: elevated fill must be lighter than the ink');
    assert.match(body, /color:\s*var\(--text-primary\)\s*;/,
        'the fill token must stay paired with the theme-aware ink');
});
