/**
 * Contrast/consistency guard for the inline "Read more" help links in settings.
 *
 * `.settings-help-link` is an <a>, so it must follow the same accent-ink link
 * system as every other link (base/typography.css):
 *   a        { color: var(--accent-ink); }
 *   a:hover  { color: var(--accent-ink-hover); text-decoration: underline; }
 *
 * `--accent-ink` is the token dedicated to link text: in the light theme it is
 * deepened with color-mix so it clears WCAG AA, whereas raw `--accent` is a
 * fill colour that sits around 2.8:1 on the light settings surface. The help
 * link used `var(--accent, #6366f1)` and only underlined on hover, bypassing
 * that system (poor light-theme contrast + no hover colour cue).
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/settings.css', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('help link uses theme-aware accent ink, not a raw fill accent', () => {
    const block = blockFor('.settings-help-link');
    assert.match(
        block,
        /color:\s*var\(--accent-ink\)\s*;/,
        'help link text must use the WCAG-AA link-ink token',
    );
    assert.doesNotMatch(
        block,
        /color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on light settings surfaces',
    );
});

test('help link hover keeps the underline and adds the ink-hover cue', () => {
    const block = blockFor('.settings-help-link:hover');
    assert.match(block, /text-decoration:\s*underline\s*;/, 'hover keeps the underline');
    assert.match(
        block,
        /color:\s*var\(--accent-ink-hover\)\s*;/,
        'hover must shift to the link-ink-hover token like global a:hover',
    );
});

test('inline help link keeps a persistent underline at rest (non-colour cue)', () => {
    const block = blockFor('.settings-help-link');
    assert.match(
        block,
        /text-decoration:\s*underline\s*;/,
        'default state must carry a persistent underline so colour is not the only link cue',
    );
    assert.doesNotMatch(
        block,
        /text-decoration:\s*none\s*;/,
        'the inline body-text link must not drop its underline in the default state',
    );
});
