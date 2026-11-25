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

/** Declaration block of the rule introduced by `anchor` (brace-balanced). */
function ruleBody(source, anchor) {
    const at = source.indexOf(anchor);
    assert.ok(at !== -1, `missing focus rule: ${anchor}`);
    const open = source.indexOf('{', at);
    assert.ok(open !== -1, `missing declaration block: ${anchor}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced declaration block: ${anchor}`);
}

const TEXT_INPUT_RULES = [
    ['components/inputs.css', '.form-group input:focus-visible,'],
    ['components/modals.css', '.pcx-prompt-input:focus-visible {'],
    ['components/modals-deferred.css', '#report-message-modal .form-input:focus-visible,'],
    ['components/dialog-stack.css', '.pcx-dialog-input:focus-visible {'],
    ['components/validated-fields.css', '.pcx-vfield-control:focus-visible {'],
    ['features/servers.css', '.form-select:focus-visible {'],
    ['features/servers.css', '.permissions-toolbar input:focus-visible {'],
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
