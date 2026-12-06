/**
 * Profile-modal offline presence label — scalar CSS-text assertions only.
 *
 * openProfileModal() in src/js/members.js paints the presence label with
 * `profile-status ${status}`, where normalizePresenceStatus() (imported from
 * ui/member-render-safety.js) whitelists online / idle / dnd / offline and
 * falls back to offline for any unknown or absent presence value. The
 * committed cascade styled .profile-status.online / .idle / .dnd but had no
 * .profile-status.offline rule, so an offline user's label kept the base
 * `--text-secondary` ink -- identical to ordinary text -- with no
 * de-emphasis, unlike every other offline surface in members.css (offline
 * presence dot and offline member name), which uses `--text-muted`.
 *
 * members.css now supplies that one missing state rule with the same existing
 * design token. This test reads stylesheets and JS as text and asserts
 * strings only -- no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/members.css');
const membersJs = read('../../src/js/members.js');
const safetyJs = read('../../src/js/ui/member-render-safety.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('members UI JS emits the offline presence status class (non-vacuity)', () => {
    assert.match(
        safetyJs,
        /new Set\(\['online', 'idle', 'dnd', 'offline'\]\)/,
        'offline is a first-class normalized presence state',
    );
    assert.match(
        safetyJs,
        /return PRESENCE_STATUSES\.has\(status\) \? status : 'offline'/,
        'unknown or missing presence normalizes to offline',
    );
    assert.match(
        membersJs,
        /const status = normalizePresenceStatus\(presenceData\.status\);/,
        'profile label derives its status through the normalizer',
    );
    assert.match(
        membersJs,
        /statusEl\.className = `profile-status \$\{status\}`/,
        'profile label emits the state class',
    );
});

test('the offline profile status has a CSS rule', () => {
    assert.doesNotThrow(() => blockFor('.profile-status.offline'));
});

test('offline label uses the existing muted token, not a bare color', () => {
    assert.match(blockFor('.profile-status.offline'), /color:\s*var\(--text-muted\)\s*;/);
});

test('the fix uses only design tokens (no hard-coded colors)', () => {
    assert.doesNotMatch(
        blockFor('.profile-status.offline'),
        /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/,
    );
});

test('the referenced token exists in the design system', () => {
    assert.match(variables, /--text-muted:\s*oklch\(/);
});

test('other presence states are untouched', () => {
    for (const sel of ['.profile-status.online', '.profile-status.idle', '.profile-status.dnd']) {
        assert.throws(() => blockFor(sel), `${sel} must stay in profile.css, not be redefined here`);
    }
});
