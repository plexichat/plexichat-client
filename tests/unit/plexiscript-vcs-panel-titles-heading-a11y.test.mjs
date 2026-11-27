// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScript VCS overlay
// panels (commit, uncommitted-diff and version-diff) titled themselves with a
// bare <strong>. A <strong> carries no heading semantics, so screen-reader
// heading navigation could not reach any of those panel titles. The title now
// declares role=heading / aria-level=2, matching the level-2 dialog-title
// convention used elsewhere in the client. Scalar source assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/plexiscript/vcs-panel.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

const TITLED = [
    ['commit panel', '<strong role="heading" aria-level="2">Local version control</strong>'],
    ['uncommitted-diff panel', '<strong role="heading" aria-level="2">Uncommitted changes</strong>'],
    ['version-diff panel', '<strong role="heading" aria-level="2">Diff: '],
];

const BARE = [
    'head.innerHTML = "<strong>Local version control</strong>";',
    'head.innerHTML = "<strong>Uncommitted changes</strong>";',
    'head.innerHTML = "<strong>Diff: " + escapeHtmlText(name || "") + "</strong>";',
];

test('PlexiScript VCS overlay titles expose level-2 heading semantics', () => {
    const s = src();
    for (const [name, expected] of TITLED) {
        assert.ok(s.includes(expected), `${name} title must declare role=heading aria-level=2`);
    }
});

test('bare <strong> overlay titles do not remain', () => {
    const s = src();
    for (const bare of BARE) {
        assert.ok(!s.includes(bare), `bare title must not remain: ${bare}`);
    }
});

test('overlay panel structure and close controls are preserved', () => {
    const s = src();
    assert.equal((s.match(/head\.className = "plexiscript-overlay-head"/g) || []).length, 3,
        'all three overlay heads keep their styling hook');
    for (const label of ['Close commit panel', 'Close uncommitted changes', 'Close file diff']) {
        assert.ok(s.includes(`aria-label", "${label}"`), `close control kept: ${label}`);
    }
    assert.ok(s.includes('escapeHtmlText(name || "")'),
        'diff title still escapes the dynamic file name');
});
