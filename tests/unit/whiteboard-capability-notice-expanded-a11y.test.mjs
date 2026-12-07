/**
 * A11Y (WCAG 4.1.2): #artifacts-toggle-btn is the disclosure for
 * #artifacts-pane. artifacts.js mirrors the pane state into aria-expanded on
 * its normal toggle path, but whiteboard.js showCapabilityNotice() revealed
 * the pane directly (remove `hidden` + add `active`) without that sync, so
 * assistive tech announced a collapsed control over a visible pane.
 * Scalar source/attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wb = readFileSync(new URL('../../src/js/whiteboard.js', import.meta.url), 'utf8');
const artifacts = readFileSync(new URL('../../src/js/artifacts.js', import.meta.url), 'utf8');

function blockAfter(src, marker) {
  const start = src.indexOf(marker);
  assert.notEqual(start, -1, `marker not found: ${marker}`);
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced block for ${marker}`);
}

const paneBlock = blockAfter(wb, 'if (pane && pane.classList.contains("hidden"))');

test('capability notice opens the pane and touches the header disclosure', () => {
  assert.match(paneBlock, /pane\.classList\.remove\("hidden"\)/, 'pane revealed on this path');
  assert.match(paneBlock, /\$\("artifacts-toggle-btn"\)/, 'header trigger resolved');
  assert.match(paneBlock, /classList\.add\("active"\)/, 'visual active state applied');
});

test('the direct open keeps aria-expanded (and name) in sync', () => {
  assert.match(paneBlock, /setAttribute\("aria-expanded",\s*"true"\)/,
    'trigger reports expanded while pane is visible');
  assert.match(paneBlock, /setAttribute\("aria-label",\s*"Hide artifacts"\)/,
    'accessible name tracks the open state');
  assert.match(paneBlock, /\.title\s*=\s*"Hide artifacts"/,
    'tooltip tracks the open state');
});

test('canonical artifacts toggle path still mirrors open state into aria-expanded', () => {
  assert.match(artifacts, /setAttribute\("aria-expanded",\s*open\s*\?\s*"true"\s*:\s*"false"\)/,
    'syncToggleLabel still owns the normal toggle path');
  assert.match(artifacts, /classList\.toggle\("active",\s*open\)/,
    'active class still mirrors open');
});
