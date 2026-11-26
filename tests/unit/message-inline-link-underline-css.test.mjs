/**
 * Inline links in message / markdown content must not rely on colour alone.
 *
 * The base `a` rule in base/typography.css sets `text-decoration: none` and
 * only adds an underline on `:hover`. Inside a chat message that leaves an
 * inline markdown link or autolink distinguished from the surrounding text
 * solely by its `--accent-ink` colour — a WCAG 1.4.1 (Use of Color) failure
 * for colour-blind readers, who may never perceive the hover-only cue.
 *
 * features/messages.css restores a persistent, hairline underline in the
 * link's own colour and lifts it onto the existing 2px spacing token, so the
 * link keeps its look while gaining a non-colour cue in every state.
 *
 * Static CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const typography = fs.readFileSync(
    new URL('../../src/css/base/typography.css', import.meta.url),
    'utf8',
);

const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

/** The declaration block for an exact selector (no pseudo-state filtering). */
function blockFor(selectorRe) {
    const plain = withoutComments(css);
    const re = new RegExp('([^{}]*?' + selectorRe + '[^{}]*?)\\{([^}]*)\\}');
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selectorRe}`);
    return { selector: match[1].trim(), block: match[2] };
}

const linkRule = () => blockFor('\\.message-text a,\\s*\\.message-link');

test('message inline links have a default-state underline rule', () => {
    const { selector, block } = linkRule();
    assert.match(selector, /\.message-text a,\s*\.message-link/,
        'rule must target message text links and message autolinks');
    assert.doesNotMatch(selector, /:(hover|focus|active)\b/,
        'the underline must be persistent (default state), not hover/focus only');
    assert.match(block, /text-decoration:\s*underline\s*;/,
        'default state must carry a persistent underline so colour is not the only cue');
});

test('the underline adds no new colour (keeps the existing link ink)', () => {
    const { block } = linkRule();
    // CSS keywords are ASCII case-insensitive: committed CSS spells it
    // `currentcolor`, which is the same keyword as `currentColor`.
    assert.match(block, /text-decoration-color:\s*currentcolor\s*;/i,
        'underline must inherit the link colour via the currentcolor keyword');
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|oklch\(|\brgba?\(/i,
        'no hard-coded colour literal — the fix must not restyle the link');
});

test('underline offset uses the existing 2px spacing token', () => {
    const { block } = linkRule();
    assert.match(block, /text-underline-offset:\s*var\(--space-3xs\)\s*;/,
        'offset must reuse the existing --space-3xs (2px) token');
    assert.doesNotMatch(block, /text-underline-offset:\s*[\d.]+px\b/,
        'no magic pixel offset — reuse the design token');
});

test('the global anchor style is untouched (scoped to message content)', () => {
    const plain = withoutComments(typography);
    const base = /(?<![.\w-])a\s*\{([^}]*)\}/.exec(plain);
    assert.ok(base, 'expected a base `a { ... }` rule in typography.css');
    assert.match(base[1], /text-decoration:\s*none\s*;/,
        'base anchors must keep text-decoration:none; the underline is scoped to messages');
});
