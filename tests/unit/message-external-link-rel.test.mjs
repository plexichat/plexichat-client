/**
 * Rendered message links that open in a new tab must carry BOTH opener tokens.
 *
 * The JS lint (check-unsafe-links.mjs) only requires one of `noopener` or
 * `noreferrer`, so a renderer that emits `rel="noopener"` passes it even though
 * the HTML entry-point standard (html-link-security.test.mjs) requires the full
 * `noopener noreferrer` pair. Rendered message content is user-reachable on
 * every chat surface, so hold it to the same standard: `noreferrer` stops the
 * referring URL (which can carry deployment details) from leaking to the
 * opened page.
 *
 * Run with: node --test tests/unit/message-external-link-rel.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const FILES = [
  'js/modules/messages/message-parser.js',
  'js/modules/messages/message-renderer.js',
];

test('rendered message blank-target links carry rel="noopener noreferrer"', () => {
  let checked = 0;
  for (const file of FILES) {
    const source = readFileSync(join(SRC, file), 'utf8');
    for (const match of source.matchAll(/<a\b[^>]*>/gis)) {
      const tag = match[0];
      if (!/\btarget\s*=\s*["'`]?_blank["'`]?/i.test(tag)) continue;
      checked += 1;
      const rel = /\brel\s*=\s*["'`]([^"'`]*)["'`]/i.exec(tag)?.[1] || '';
      assert.ok(
        rel.includes('noopener') && rel.includes('noreferrer'),
        `${file}: blank-target link is missing noopener/noreferrer: ${tag.trim()}`,
      );
    }
  }
  assert.ok(checked >= 6, `expected to check the message blank-target links, found ${checked}`);
});
