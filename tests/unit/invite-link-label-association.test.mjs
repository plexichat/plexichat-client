/**
 * A11y regression: src/app.html renders a visible <label>Invite Link</label>
 * next to a readonly <input id="invite-link">. Before the fix the label had no
 * `for` attribute and the input had no `aria-label`, so the control had no
 * programmatic accessible name (the visible label vanished for screen readers).
 *
 * Assertions stay scalar/boolean source checks: no DOM deep-diff (see
 * scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/app.html', import.meta.url),
    'utf8',
);

/** The visible "Invite Link" label plus the input that follows it. */
function inviteLinkGroup() {
    const m = SRC.match(
        /<label\b[^>]*>\s*Invite Link\s*<\/label>[\s\S]*?<input\b[^>]*\bid="invite-link"[^>]*>/,
    );
    return m ? m[0] : '';
}

test('the Invite Link label is programmatically associated with its input', () => {
    const group = inviteLinkGroup();
    assert.ok(group, 'expected the Invite Link label and input in src/app.html');
    const labelled = /<label\b[^>]*\bfor="invite-link"/.test(group)
        && /<input\b[^>]*\bid="invite-link"/.test(group);
    const selfNamed = /<input\b[^>]*\bid="invite-link"[^>]*\baria-label="[^"]+"/.test(group);
    assert.ok(labelled || selfNamed,
        'the label must name the input via for/id (or the input via aria-label)');
});
