/**
 * Profile modal layout + close-control regressions.
 *
 * The profile modal's full-screen root previously carried the content card's
 * 360px max-width, which pinned the overlay to the left and left a narrow
 * blurred strip. Close buttons also inherited a hairline underline from
 * surrounding link/header styles. These tests read the stylesheet directly so
 * the layout contract is checked without a browser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../src/css', import.meta.url));
const PROFILE = fs.readFileSync(path.join(ROOT, 'features/profile.css'), 'utf8');
const BUTTONS = fs.readFileSync(path.join(ROOT, 'components/buttons.css'), 'utf8');

function stripComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function blockEnd(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    throw new Error('unbalanced CSS block');
}

/** Split a selector list on commas outside functional pseudo-classes. */
function splitSelectors(prelude) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < prelude.length; i += 1) {
        if (prelude[i] === '(') depth += 1;
        else if (prelude[i] === ')') depth -= 1;
        else if (prelude[i] === ',' && depth === 0) {
            parts.push(prelude.slice(start, i).trim());
            start = i + 1;
        }
    }
    parts.push(prelude.slice(start).trim());
    return parts.filter(Boolean);
}

/** Parse rules with their at-rule context, returning exact selector matches. */
function rules(css) {
    const source = stripComments(css);
    const found = [];
    const stack = [];
    let pending = '';
    for (let i = 0; i < source.length; i += 1) {
        const char = source[i];
        if (char === ';') {
            pending = '';
        } else if (char === '}') {
            stack.pop();
            pending = '';
        } else if (char === '{') {
            const prelude = pending.trim();
            pending = '';
            if (prelude.startsWith('@')) {
                stack.push(prelude);
                continue;
            }
            const end = blockEnd(source, i);
            const declarations = new Map();
            for (const match of source.slice(i + 1, end).matchAll(/([-a-z]+)\s*:\s*([^;]+)/gi)) {
                declarations.set(match[1].toLowerCase(), match[2].trim());
            }
            for (const selector of splitSelectors(prelude)) {
                found.push({ selector, atRules: [...stack], declarations });
            }
            i = end;
        } else {
            pending += char;
        }
    }
    return found;
}

function ruleFor(css, selector, atRule = null) {
    const matches = rules(css).filter((rule) =>
        rule.selector === selector && (atRule ? rule.atRules.includes(atRule) : rule.atRules.length === 0),
    );
    assert.ok(matches.length > 0, `missing CSS rule ${selector}${atRule ? ` in ${atRule}` : ''}`);
    const declarations = new Map();
    for (const match of matches) {
        for (const [property, value] of match.declarations) declarations.set(property, value);
    }
    return declarations;
}

test('the profile modal root spans the viewport instead of shrink-wrapping left', () => {
    const root = ruleFor(PROFILE, '.modal-profile');
    assert.equal(root.get('width'), '100%');
    assert.equal(root.get('max-width'), 'none');
});

test('the profile card keeps its own bounded desktop width', () => {
    const card = ruleFor(PROFILE, '.modal-profile .modal-content');
    assert.equal(card.get('max-width'), '400px');
    assert.match(card.get('width'), /^min\(400px,\s*calc\(100vw - 32px\)\)$/);
});

test('the mobile profile card cannot overflow the viewport', () => {
    const card = ruleFor(
        PROFILE,
        '.modal-profile .modal-content',
        '@media (width <= 600px)',
    );
    assert.equal(card.get('width'), 'calc(100% - 32px)');
    assert.equal(card.get('max-width'), 'none');
    assert.equal(card.get('max-height'), 'calc(100dvh - 32px)');
});

test('close and icon buttons suppress inherited underlines and borders', () => {
    for (const selector of ['button.icon-btn', 'button.close-btn', 'button.modal-close']) {
        const button = ruleFor(BUTTONS, selector);
        assert.equal(button.get('border-bottom'), '0');
        assert.equal(button.get('text-decoration'), 'none');
    }
});

test('theme-next modal headers with a close control have no underline rule', () => {
    const header = ruleFor(
        BUTTONS,
        'body.theme-next .modal-header:has(.close-btn, .icon-btn, .modal-close)',
    );
    assert.equal(header.get('border-bottom'), '0');
});
