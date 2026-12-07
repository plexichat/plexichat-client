/**
 * UI-ZA27 scalar guard: mentions.js emits role pings as
 * `<span class="mention role-mention" ...>`, but `role-mention` had no CSS rule
 * anywhere in the committed cascade: a mass @role rendered as the exact same
 * filled accent pill as a single-user @mention, with no way to tell a role
 * broadcast from pinging a person. Assert the fix's declarations directly from
 * the stylesheet: scalar/string assertions only, no DOM and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const mentionsCss = load('components/mentions.css');
const mentionsJs = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/mentions.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('message mention markup still emits the role-mention marker', () => {
    assert.match(mentionsJs, /class="mention role-mention"/);
});

test('role pings get a distinct themed pill instead of the user-mention fill', () => {
    const block = blockFor(mentionsCss, '.mention.role-mention');
    assert.match(block, /background:\s*var\(--accent-soft\)\s*;/);
    assert.match(block, /color:\s*var\(--accent-ink\)\s*;/);
    assert.match(block, /box-shadow:\s*inset 0 0 0 1px rgb\(var\(--accent-rgb\),\s*[\d.]+\)\s*;/);
});

test('role pings keep a hover affordance with themed ink', () => {
    const block = blockFor(mentionsCss, '.mention.role-mention:hover');
    assert.match(block, /background:\s*rgb\(var\(--accent-rgb\),\s*[\d.]+\)\s*;/);
    assert.match(block, /text-decoration:\s*underline\s*;/);
});

test('role mention rule introduces no hard-coded colours', () => {
    for (const sel of ['.mention.role-mention', '.mention.role-mention:hover']) {
        const block = blockFor(mentionsCss, sel);
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, `${sel} must stay theme-aware`);
    }
});
