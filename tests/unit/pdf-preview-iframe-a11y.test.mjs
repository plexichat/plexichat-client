import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(
  path.resolve(here, '../../src/js/modules/messages/message-ui.js'),
  'utf8',
);
const tag = (src.match(/<iframe\b[^>]*>/) || [''])[0];

test('PDF preview iframe has a descriptive title (WCAG 4.1.2)', () => {
  assert.match(tag, /\btitle="[^"]+"/, 'iframe carries a non-empty title attribute');
  assert.match(
    src,
    /iframe\.title\s*=\s*"PDF preview: "/,
    'title is updated to name the document being previewed',
  );
});

test('PDF preview iframe uses least-privilege sandbox', () => {
  assert.match(tag, /\bsandbox=""/, 'iframe is sandboxed with no capabilities');
  assert.doesNotMatch(tag, /allow-scripts/, 'no allow-scripts on preview content');
  assert.doesNotMatch(tag, /allow-same-origin/, 'no allow-same-origin on preview content');
});

test('PDF preview container is titled', () => {
  assert.match(
    src,
    /<h2 id="pdf-preview-title">PDF Preview<\/h2>/,
    'visible heading titles the embedded document container',
  );
});
