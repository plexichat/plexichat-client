/**
 * Text-input keyboard focus rings must use the theme-aware --focus-ring token.
 *
 * These controls used `outline: none` plus a 2px low-alpha accent box-shadow
 * (`rgb(var(--accent-rgb), 0.12..0.2)`). In the light theme `--accent` stays a
 * pale mint (~1.5:1 on white) and the alpha shadow is effectively invisible,
 * so keyboard focus had no indicator clearing 3:1. --focus-ring is the shared
 * double ring (`0 0 0 2px var(--bg-primary), 0 0 0 4px var(--ring)`); --ring
 * deepens to --accent-ink in the light theme, so both themes keep a >=2px ring.
 *
 * Reads stylesheets as text only — no DOM, no happy-dom deep diff, scalar /
 * string assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../../src/css/', import.meta.url);

function css(relative) {
    return readFileSync(new URL(relative, ROOT), 'utf8');
}

/** Split a selector list on commas at parenthesis depth zero. */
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

/** Style rules with their full at-rule context (outermost first). */
function rulesWithContext(source) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [];
    const stack = [];
    let prelude = '';
    let i = 0;
    while (i < plain.length) {
        const ch = plain[i];
        if (ch === ';') { prelude = ''; i += 1; continue; }
        if (ch === '}') { stack.pop(); prelude = ''; i += 1; continue; }
        if (ch !== '{') { prelude += ch; i += 1; continue; }
        const head = prelude.trim().replace(/\s+/g, ' ');
        prelude = '';
        if (head.startsWith('@')) { stack.push(head); i += 1; continue; }
        let depth = 0;
        let close = i;
        for (; close < plain.length; close += 1) {
            if (plain[close] === '{') depth += 1;
            else if (plain[close] === '}') {
                depth -= 1;
                if (depth === 0) break;
            }
        }
        assert.equal(depth, 0, `unbalanced block for ${head}`);
        rules.push({ selectors: splitSelectors(head), context: [...stack], body: plain.slice(i + 1, close) });
        i = close + 1;
    }
    return rules;
}

/**
 * Body of the one top-level rule whose selector list contains `selector`.
 * A forced-colors redraw of the same selector is a different rule with a
 * non-empty context, so it can neither satisfy nor shadow the base check.
 */
function ruleBody(source, selector) {
    const matches = rulesWithContext(source)
        .filter((rule) => rule.context.length === 0 && rule.selectors.includes(selector));
    assert.equal(matches.length, 1, `expected exactly one top-level rule for ${selector}`);
    return matches[0].body;
}

const TEXT_INPUT_RULES = [
    ['components/inputs.css', '.form-group input:focus-visible'],
    ['components/modals.css', '.pcx-prompt-input:focus-visible'],
    ['components/modals-deferred.css', '#report-message-modal .form-input:focus-visible'],
    ['components/dialog-stack.css', '.pcx-dialog-input:focus-visible'],
    ['components/validated-fields.css', '.pcx-vfield-control:focus-visible'],
    ['features/servers.css', '.form-select:focus-visible'],
    ['features/servers.css', '.permissions-toolbar input:focus-visible'],
];

test('every text-input focus rule draws the shared --focus-ring token', () => {
    for (const [file, anchor] of TEXT_INPUT_RULES) {
        const body = ruleBody(css(file), anchor);
        assert.match(
            body,
            /box-shadow:\s*var\(--focus-ring\)\s*;/,
            `${file} ${anchor} must use --focus-ring`,
        );
        assert.doesNotMatch(
            body,
            /box-shadow:\s*0 0 0 \d+px (rgb\(|color-mix\()/i,
            `${file} ${anchor} must not use a low-alpha literal ring`,
        );
    }
});

test('--focus-ring is a >=2px double ring driven by the theme-aware --ring token', () => {
    const variables = css('base/variables.css');
    assert.match(
        variables,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/,
    );
    // Light theme deepens --ring so the outer 2px edge clears 3:1 on white.
    const lightStart = variables.indexOf('[data-theme="light"]');
    assert.ok(lightStart !== -1, 'missing light theme block');
    const light = variables.slice(lightStart, variables.indexOf('\n[data-theme=', lightStart + 2));
    assert.match(light, /--ring:\s*var\(--accent-ink\)\s*;/);
});

test('global keyboard ring is 2px --ring and forced-colors keeps a CanvasText outline', () => {
    const reset = css('base/reset.css');
    assert.match(reset, /:focus-visible\s*\{\s*outline:\s*2px solid var\(--ring\);/);
    assert.match(
        reset,
        /@media \(forced-colors: active\)\s*\{\s*:focus-visible\s*\{\s*outline:\s*2px solid CanvasText !important;/,
    );
});

test('the focus-rule scan attributes rules to their full at-rule context (self-test)', () => {
    const synthetic = [
        '/* .a:focus-visible { box-shadow: none; } */',
        '@media (forced-colors: active) {',
        '    .a:focus-visible { outline: 2px solid CanvasText; }',
        '}',
        '@media (width <= 600px) {',
        '    .a:focus-visible, .b:focus-visible { box-shadow: var(--focus-ring); }',
        '}',
        '.a:focus-visible, .b:focus-visible { box-shadow: var(--focus-ring); }',
    ].join('\n');
    const body = ruleBody(synthetic, '.a:focus-visible');
    assert.match(body, /var\(--focus-ring\)/,
        'the top-level grouped rule is the one inspected');
    assert.doesNotMatch(body, /CanvasText/,
        'the forced-colors redraw does not shadow the base rule');
    assert.throws(() => ruleBody(synthetic, '.missing:focus-visible'),
        /exactly one top-level rule/,
        'an absent selector is reported, not silently matched in a nested block');
});
