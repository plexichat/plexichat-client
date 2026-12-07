// Accessibility regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the PlexiScript run
// panel terminal input in src/js/plexiscript/lifecycle.js rendered with only
// its placeholder ("Evaluate a JS expression…") as an accessible name. No
// <label>, aria-label or aria-labelledby was associated, so assistive tech
// announced a hint that vanishes once the user types. The input now declares
// an explicit aria-label. Scalar / source assertions only — no happy-dom DOM
// deep-diff (see scripts/run-node-test.mjs for why that is unsafe here).
// These assertions fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/plexiscript/lifecycle.js', import.meta.url),
    'utf8',
);

const NEEDLE = 'class="plexiscript-terminal-input"';

/** The single terminal <input> markup line from ensureModal(). */
function terminalInputLine() {
    const lines = SRC.split('\n').filter((line) => line.includes(NEEDLE));
    assert.equal(lines.length, 1, 'expected exactly one PlexiScript terminal input');
    return lines[0];
}

test('PlexiScript terminal input keeps its placeholder hint', () => {
    assert.match(terminalInputLine(), /placeholder="Evaluate a JS expression…"/);
});

test('PlexiScript terminal input declares an explicit accessible name', () => {
    assert.match(terminalInputLine(), /aria-label="Evaluate a JS expression"/);
});

test('no placeholder-only PlexiScript terminal input remains', () => {
    const line = terminalInputLine();
    assert.doesNotMatch(line, /aria-labelledby=/, 'must not rely on a deferred label reference');
    assert.doesNotMatch(SRC, /<label[^>]*for="[^"]*terminal-input"/, 'no <label for> was added elsewhere');
    // Unfixed markup ran straight from the placeholder to the self-closing slash.
    assert.doesNotMatch(line, /expression…"\s*\/>/);
});
