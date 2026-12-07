// Accessibility regression: the "Desktop notifications" preference on the
// Settings > Notifications page is a toggle switch visually -- its native
// checkbox is visually hidden by .toggle input in inputs.css, and the
// .toggle-slider conveys on/off only through fill color and knob position.
// The markup shipped it as a bare <input type="checkbox"> with no switch
// role, so assistive tech could only announce a generic checkbox and never
// the switch metaphor the sighted user sees.
//
// Because setupAppearanceSettings() rewrites .checked from localStorage on
// boot (and every change handler toggles it again), the correct fix is an
// explicit switch ROLE on the native checkbox: its checkedness is then
// exposed as the switch state and stays in sync automatically. A static
// aria-checked would go stale as soon as the stored preference differs from
// the markup, so it must not be added here.
//
// Assertions are scalar/boolean only; no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS_HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const labelMatch = SETTINGS_HTML.match(
    /<label[^>]*>\s*<input\b[^>]*\bid="desktop-notifications"[^>]*>[\s\S]*?<\/label>/,
);
assert.ok(labelMatch, 'Desktop notifications label block is present in settings.html');
const labelBlock = labelMatch[0];
const inputTag = labelBlock.match(/<input\b[^>]*>/)?.[0];
assert.ok(inputTag, 'the preference control is an input');

test('the notification toggle is exposed to AT as a switch, not a bare checkbox', () => {
    assert.match(inputTag, /\brole="switch"/, 'the visible toggle carries an explicit switch role');
});

test('the switch state stays in sync via the native checked property', () => {
    assert.match(inputTag, /\btype="checkbox"/, 'the control is a native checkbox');
    assert.doesNotMatch(
        inputTag,
        /\baria-checked=/,
        'no static aria-checked that could desync from the live .checked value',
    );
});

test('the notification toggle keeps its programmatic label', () => {
    assert.match(labelBlock, /Desktop notifications/, 'visible text labels the control via the wrapping label');
});
