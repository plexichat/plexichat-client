/**
 * PlexiScribe review-note bodies: keep preformatted whitespace, gain a real
 * wrap opportunity at narrow widths.
 *
 * `.plexiscribe-note-item-body` is the `flex: 1` body of a user-authored
 * review note. With `white-space: pre-wrap; overflow-wrap: break-word;` a
 * long unbroken token keeps its full min-content width, so the flex row still
 * overflows at narrow widths (WCAG 1.4.10); `break-word` does not reduce
 * min-content. This stylesheet already establishes
 * `white-space: pre-wrap; overflow-wrap: anywhere;` on
 * `.plexiscribe-comment-body` and `.plexiscribe-mailmerge-preview`.
 * Standardize the note body onto that pattern without changing its
 * preformatted whitespace.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM construction/deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/plexiscribe.css', import.meta.url);
const css = readFileSync(CSS_URL, 'utf8');

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in plexiscribe.css`);
  return m[1];
}

test('review note body preserves pre-wrap and uses the anywhere wrap pattern', () => {
  const body = ruleBody(css, '.plexiscribe-note-item-body');
  assert.match(body, /white-space:\s*pre-wrap\s*;/, 'keep line breaks and spacing (preformatted semantics)');
  assert.match(body, /overflow-wrap:\s*anywhere\s*;/, 'unbroken user tokens must wrap inside the narrow flex row');
  assert.doesNotMatch(body, /word-break:\s*break-all\b/, 'break-all would split every word mid-token');
  assert.doesNotMatch(body, /overflow-wrap:\s*break-word\b/, 'break-word leaves min-content too wide for the flex row');
});

test('the established pre-wrap + anywhere pattern stays intact', () => {
  const body = ruleBody(css, '.plexiscribe-comment-body');
  assert.match(body, /white-space:\s*pre-wrap\s*;/, 'comment body stays preformatted');
  assert.match(body, /overflow-wrap:\s*anywhere\s*;/, 'comment body keeps its wrap opportunity');
});
