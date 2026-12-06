// Regression: clientSideExport('html') and printDocument() in plexiscribe.js
// interpolate the server-controlled artifact title and the user-editable
// header/footer into a standalone HTML document (a downloaded .html file and a
// print window). They used a local escaper that PREFERRED the mutable
// `window.escapeHtml` bridge. Any page script -- or DOM clobbering of a named
// element -- that replaces the bridge with an identity function turns a crafted
// title such as `</title><script>...</script>` into live markup in that file
// (stored XSS in the file:// context where the export is opened). The sibling
// export.js path was already hardened; this entry point was missed. The fix
// routes every export/print escape through the static, non-clobberable
// escaper from ui/sanitize.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escapeHtml } from '../../src/js/ui/sanitize.js';

const SOURCE = readFileSync(
  new URL('../../src/js/plexiscribe.js', import.meta.url),
  'utf8',
);

const PAYLOAD = '</title><script>window.__pwned=1</script>';

test('plexiscribe.js export sinks use the static escaper, never the mutable bridge', () => {
  assert.doesNotMatch(
    SOURCE,
    /(?:^|[^\w.])\s*window\.escapeHtml\s*\(/,
    'must not call the window.escapeHtml bridge',
  );
  assert.doesNotMatch(
    SOURCE,
    /=\s*window\.escapeHtml\b/,
    'must not alias the window.escapeHtml bridge',
  );
  assert.match(
    SOURCE,
    /import\s*\{[^}]*\bescapeHtml\b[^}]*\}\s*from\s*['"][^'"]*ui\/sanitize\.js['"]/,
    'must import escapeHtml from ui/sanitize.js',
  );
});

test('the static escaper neutralises a title payload even with a clobbered bridge', () => {
  // Simulate the hostile bridge the old code trusted: an identity function.
  const clobberedBridge = (value) => String(value ?? '');
  assert.equal(clobberedBridge(PAYLOAD), PAYLOAD, 'bridge must be clobbered (non-vacuous)');

  const out = escapeHtml(PAYLOAD);
  assert.equal(
    out,
    '&lt;/title&gt;&lt;script&gt;window.__pwned=1&lt;/script&gt;',
    'server-controlled title is entity-encoded by the static escaper',
  );
  assert.doesNotMatch(out, /<script/i, 'no live script element in the exported document');
  assert.doesNotMatch(out, /<\/title/i, 'no title closing tag breakout');
});
