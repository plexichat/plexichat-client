// Accessibility regression: every visual on/off toggle on the Settings page
// uses the shared `label.toggle` + `span.toggle-slider` markup. N2033 fixed
// only #desktop-notifications; its 29 siblings (notifications, privacy,
// appearance, voice, editor defaults) still announce as generic checkboxes.
//
// The fix is an explicit switch ROLE on each native checkbox: checkedness is
// then exposed as switch state and stays in sync as setup*Settings() rewrites
// .checked from localStorage. A static aria-checked would go stale, so it must
// not be added. Assertions are scalar/boolean only; no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS_HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const toggleBlocks = [...SETTINGS_HTML.matchAll(
    /<label\b[^>]*\bclass="toggle[^"]*"[^>]*>[\s\S]*?<\/label>/g,
)].map((match) => match[0]);

const visualSwitches = toggleBlocks
    .map((block) => ({ block, input: block.match(/<input\b[^>]*>/)?.[0] ?? '' }))
    .filter(({ block, input }) => /\btype="checkbox"/.test(input) && /toggle-slider/.test(block));

const idOf = ({ input }) => input.match(/\bid="([^"]+)"/)?.[1] ?? '(no-id)';

test('all settings visual switches are discovered', () => {
    assert.ok(visualSwitches.length >= 30, `expected >= 30 visual switches, found ${visualSwitches.length}`);
    for (const id of [
        'desktop-notifications', 'notification-sounds', 'dm-notifications',
        'allow-dms', 'compact-mode', 'plexiscript-word-wrap',
    ]) {
        assert.ok(visualSwitches.some((toggle) => idOf(toggle) === id), `${id} is a discovered visual switch`);
    }
});

test('every settings visual switch is exposed to AT as a switch', () => {
    const missing = visualSwitches
        .filter((toggle) => !/\brole="switch"/.test(toggle.input))
        .map(idOf);
    assert.equal(missing.length, 0, `visual switches missing role="switch": ${missing.join(', ')}`);
});

test('every switch keeps state in sync via native checked (no static aria-checked)', () => {
    for (const toggle of visualSwitches) {
        assert.match(toggle.input, /\btype="checkbox"/, `${idOf(toggle)} is a native checkbox`);
        assert.doesNotMatch(toggle.input, /\baria-checked=/, `${idOf(toggle)} has no static aria-checked`);
    }
});

test('bot capability rows stay ordinary checkboxes, not visual switches', () => {
    const capabilityRows = [...SETTINGS_HTML.matchAll(
        /<label class="checkbox-label">\s*<input\b[^>]*\bid="cap-[^"]+"[^>]*>/g,
    )].map((match) => match[0]);
    assert.equal(capabilityRows.length, 4, 'four capability checkboxes present');
    for (const row of capabilityRows) {
        assert.doesNotMatch(row, /\brole="switch"/, 'capability rows are native checkboxes, not switches');
    }
});
