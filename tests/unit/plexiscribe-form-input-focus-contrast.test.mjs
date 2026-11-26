/**
 * PlexiScribe dialog text fields (`.plexiscribe-form-input`) are real <input>
 * and <textarea> elements created by prompt-dialogs.js and focused by keyboard.
 * Their `:focus` rule drew `outline: 2px solid var(--accent)`. In the light
 * theme `--accent` stays a pale mint (~1.5:1 on white), so the keyboard focus
 * ring fell below the 3:1 WCAG 1.4.11 minimum. `--ring` is the theme-aware
 * token used by the global `:focus-visible` rule in base/reset.css: it deepens
 * to `--accent-ink` in the light theme and stays the bright accent on dark
 * themes, so the ring remains visible in every theme.
 *
 * Reads stylesheets and source as text only - scalar/string assertions, no
 * DOM and no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../../src/', import.meta.url);
const css = readFileSync(new URL('css/features/plexiscribe.css', ROOT), 'utf8');
const tokens = readFileSync(new URL('css/base/variables.css', ROOT), 'utf8');
const dialogs = readFileSync(new URL('js/plexiscribe/prompt-dialogs.js', ROOT), 'utf8');

/** Declaration block of the rule introduced by `selector` (brace-balanced). */
function ruleBody(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block: ${selector}`);
}

test('dialog fields are real, keyboard-focusable input/textarea controls', () => {
    assert.match(dialogs, /document\.createElement\('input'\)/);
    assert.match(dialogs, /document\.createElement\('textarea'\)/);
    assert.match(dialogs, /input\.className = 'plexiscribe-form-input'/);
});

test('focus outline uses the theme-aware --ring token, not the pale --accent', () => {
    const body = ruleBody(css, '.plexiscribe-form-input:focus');
    assert.match(
        body,
        /outline:\s*2px solid var\(--ring\)\s*;/,
        'the keyboard focus ring must follow the global :focus-visible token',
    );
    assert.doesNotMatch(
        body,
        /outline:\s*2px solid var\(--accent\)\s*;/,
        'a 2px pale --accent outline falls below 3:1 in the light theme',
    );
});

test('--ring stays theme-aware: --accent on dark, --accent-ink in light', () => {
    assert.match(tokens, /--ring:\s*var\(--accent\)\s*;/);
    const lightStart = tokens.indexOf('[data-theme="light"]');
    assert.ok(lightStart !== -1, 'missing light theme block');
    const lightEnd = tokens.indexOf('\n[data-theme=', lightStart + 2);
    const light = tokens.slice(lightStart, lightEnd === -1 ? undefined : lightEnd);
    assert.match(light, /--ring:\s*var\(--accent-ink\)\s*;/);
    assert.match(light, /--accent-ink:\s*color-mix\(in oklch, var\(--accent\), black 45%\)\s*;/);
});
