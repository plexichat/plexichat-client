// A11y regression (WCAG 4.1.3 Status Messages): the Forward modal's inline
// #forward-error is the only feedback for the async PlexiAPI.forwardMessage()
// round-trip ("nope" / network error copy). It used to be a plain
// <div class="error-message"> with no live-region semantics, so a refused
// forward was never announced. It is now an assertive alert. Scalar /
// attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const JS_URL = new URL('../../src/js/features/forward.js', import.meta.url);
const src = readFileSync(JS_URL, 'utf8');

const errorTags = src.match(/<div[^>]*\bid=["']forward-error["'][^>]*>/gi) || [];

test('forward modal has exactly one inline error element', () => {
  assert.equal(errorTags.length, 1, 'one #forward-error element in the modal template');
});

test('forward inline error is an assertive live region', () => {
  const tag = errorTags[0];
  assert.match(tag, /\brole\s*=\s*["']alert["']/i, '#forward-error must expose role=alert');
  assert.match(tag, /\baria-live\s*=\s*["']assertive["']/i, '#forward-error must expose aria-live=assertive');
});

test('forward error is populated from the async forward result', () => {
  assert.equal(
    /await\s+PlexiAPI\.forwardMessage\(/.test(src)
      && /#forward-error['"]\s*\)\.textContent\s*=/.test(src),
    true,
    'an async forward failure writes text into #forward-error',
  );
});
