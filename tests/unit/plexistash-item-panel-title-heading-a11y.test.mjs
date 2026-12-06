// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash item-detail
// workspace titled itself with a bare <strong class="plexistash-title">. That
// <strong> carried no heading semantics, so screen-reader heading navigation
// could not reach the visible panel title. Sibling suite overlays already
// declare role=heading / aria-level=2 on their titles. Scalar source assertions
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

test('PlexiStash item panel title exposes level-2 heading semantics', () => {
    const s = src();
    assert.ok(s.includes("title.setAttribute('role', 'heading')"),
        'title must declare role=heading');
    assert.ok(s.includes("title.setAttribute('aria-level', '2')"),
        'title must declare aria-level=2, matching sibling suite overlay heads');
});

test('bare <strong> PlexiStash panel title does not remain', () => {
    const s = src();
    assert.ok(!/title\.className = 'plexistash-title';\s*title\.textContent = item\.title/.test(s),
        'bare title with no heading semantics must not remain');
});

test('PlexiStash workspace structure and rename updater are preserved', () => {
    const s = src();
    assert.ok(s.includes("root.className = 'plexistash-workspace plexisuite-domain-workspace'"),
        'workspace surface class is preserved');
    assert.ok(s.includes("title.className = 'plexistash-title'"), 'title styling hook is preserved');
    assert.ok(s.includes("beginRename(title, renameBtn)"), 'inline rename still targets the title element');
    assert.ok(s.includes("titleEl.textContent = state.item.title || 'Untitled item';"),
        'dynamic title updater still updates the same (now heading) element');
});
