// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum Edit history
// panel is a role="dialog" whose visible title was a bare <strong>, unlike
// every sibling PlexiSum panel title, which carries role=heading aria-level=2.
// Screen-reader heading navigation could not reach it. Scalar source
// assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url);

function historyPanelBody() {
  const src = readFileSync(SRC, 'utf8');
  const start = src.indexOf('function openHistoryPanel()');
  assert.ok(start >= 0, 'editing.js must define openHistoryPanel');
  const end = src.indexOf('function createHistoryIcon()', start + 1);
  assert.ok(end > start, 'openHistoryPanel body must be bounded');
  return src.slice(start, end);
}

test('edit history panel keeps its dialog role and accessible name', () => {
  const body = historyPanelBody();
  assert.match(body, /panel\.setAttribute\(['"]role['"]\s*,\s*['"]dialog['"]\)/,
    'panel keeps its dialog role');
  assert.match(body, /setAttribute\(['"]aria-label['"]\s*,\s*['"]Edit history['"]\)/,
    'panel keeps its accessible name');
});

test('edit history visible title exposes level-2 heading semantics', () => {
  const body = historyPanelBody();
  assert.match(
    body,
    /const title = document\.createElement\(['"]strong['"]\);\s*title\.setAttribute\(['"]role['"]\s*,\s*['"]heading['"]\);\s*title\.setAttribute\(['"]aria-level['"]\s*,\s*['"]2['"]\);\s*title\.textContent = ['"]Edit history['"];/,
    'visible <strong> title must declare role=heading and aria-level=2');
  assert.doesNotMatch(
    body,
    /const title = document\.createElement\(['"]strong['"]\);\s*title\.textContent = ['"]Edit history['"];/,
    'bare <strong> title must not remain');
});

test('edit history title heading level matches sibling PlexiSum panels', () => {
  const body = historyPanelBody();
  assert.match(body, /title\.setAttribute\(['"]aria-level['"]\s*,\s*['"]2['"]\)/,
    'level 2 matches the role=heading aria-level=2 sibling convention');
});
