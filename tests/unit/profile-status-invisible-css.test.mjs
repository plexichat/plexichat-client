/**
 * The `invisible` presence state in the friends profile modal.
 *
 * src/js/friends/profile/index.js builds the status pill with
 * `statusEl.className = \`profile-status ${status}\``, where `status` is
 * whitelisted by safePresence() (which includes `invisible`) and rendered as
 * the literal label "Invisible" by formatStatusText(). The committed cascade
 * styled only .profile-status.online / .idle / .dnd, so the invisible state
 * had no rule of its own and fell back to the bare base ink. Worse, the
 * shared `.invisible { visibility: hidden; }` helper (imported after
 * profile.css) hid the whole label. Scalar/attribute assertions only: read
 * the sources as text, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/profile.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/friends/profile/index.js');
const safety = read('../../src/js/friends/lists/render-safety.js');
const formatting = read('../../src/js/friends/events/index.js');
const helpers = read('../../src/css/utilities/helpers.css');
const variables = read('../../src/css/base/variables.css');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('profile UI emits the invisible status state and its label', () => {
    assert.match(js, /statusEl\.className = `profile-status \$\{status\}`/, 'status pill uses the state class');
    assert.match(safety, /PRESENCE_STATES = new Set\(\[[^\]]*'invisible'[^\]]*\]\)/, 'invisible is a whitelisted presence state');
    assert.match(formatting, /case 'invisible':\s*label = 'Invisible';/, 'the pill has a real "Invisible" label');
});

test('the shared invisible utility hides any element carrying that class', () => {
    assert.match(helpers, /\.invisible\s*\{[^}]*visibility:\s*hidden\s*;/s, 'helpers.css hides .invisible elements');
});

test('profile.css now gives the invisible status its own rule', () => {
    const rule = blockFor('.profile-status.invisible');
    assert.match(rule, /visibility:\s*visible\s*;/, 'counter the global .invisible utility so the label shows');
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/, 'use the established offline/invisible ink token');
});

test('the fix uses only existing design tokens and no hard-coded colours', () => {
    const rule = blockFor('.profile-status.invisible');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, 'no hard-coded colours');
    assert.match(variables, /--text-muted:/, '--text-muted exists in the design system');
});

test('sibling online / idle / dnd status rules are untouched', () => {
    assert.match(blockFor('.profile-status.online'), /color:\s*var\(--success\)\s*;/);
    assert.match(blockFor('.profile-status.idle'), /color:\s*var\(--warning\)\s*;/);
    assert.match(blockFor('.profile-status.dnd'), /color:\s*var\(--error\)\s*;/);
    assert.match(blockFor('.profile-status'), /background:\s*var\(--bg-tertiary\)\s*;/);
});
