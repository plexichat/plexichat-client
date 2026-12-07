// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScript VCS workbench
// overlay titled itself with a bare <strong> ("Local version control"), and its
// diff overlay appended a bare <strong> whose textContent was the diff title.
// Neither carried heading semantics, so screen-reader heading navigation could
// not reach either visible panel title. The workbench section headings were
// <h4>, which would skip level 3 beneath the new level-2 overlay title.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/plexiscript/vcs-workbench.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

test('VCS workbench overlay title exposes level-2 heading semantics', () => {
    const s = src();
    assert.ok(s.includes('<strong role="heading" aria-level="2">Local version control</strong>'),
        'workbench title must declare role=heading and aria-level=2');
    assert.ok(!s.includes("'<strong>Local version control</strong>' +"),
        'bare workbench title must not remain');
});

test('VCS workbench diff overlay title exposes level-2 heading semantics', () => {
    const s = src();
    const start = s.indexOf('function showDiff(');
    assert.ok(start >= 0, 'showDiff must be defined');
    const end = s.indexOf('function closeDiff(', start + 1);
    assert.ok(end > start, 'showDiff body must be bounded');
    const body = s.slice(start, end);
    assert.match(body, /document\.createElement\('strong'\)/, 'diff title element preserved');
    assert.match(body, /heading\.textContent = title/, 'diff title text preserved');
    assert.match(body, /heading\.setAttribute\('role', 'heading'\)/, 'diff title declares role=heading');
    assert.match(body, /heading\.setAttribute\('aria-level', '2'\)/, 'diff title declares aria-level=2');
});

test('VCS workbench sections are h3 so the outline never skips h2 -> h4', () => {
    const s = src();
    for (const label of ['Staged changes', 'Unstaged changes', 'History']) {
        assert.ok(s.includes(`<h3>${label}</h3>`), `${label} section must be h3 beneath the level-2 panel title`);
        assert.ok(!s.includes(`<h4>${label}</h4>`), `${label} must not remain h4`);
    }
});

test('VCS workbench overlay structure and controls are preserved', () => {
    const s = src();
    assert.ok(s.includes("panel.className = 'plexiscript-overlay plexiscript-vcs-workbench';"),
        'workbench surface class is preserved');
    assert.ok(s.includes("diffPanel.className = 'plexiscript-overlay plexiscript-diff-panel';"),
        'diff overlay surface class is preserved');
    assert.ok(s.includes('aria-label="Close VCS workbench"'), 'workbench close control is preserved');
    assert.ok(s.includes("closeBtn.setAttribute('aria-label', 'Close diff panel');"),
        'diff close control is preserved');
});
