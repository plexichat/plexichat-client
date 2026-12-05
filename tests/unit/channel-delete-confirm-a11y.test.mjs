/**
 * A11Y regression: channel deletion used the browser-native confirm(), which the
 * app cannot label, cannot focus deterministically and cannot tie to the Delete
 * control for focus restoration. It now delegates to the shared showConfirm()
 * dialog (labelled role=dialog, Escape cancel, opener focus restore). The
 * shared dialog ignores any focusConfirm request for destructive dialogs so
 * Cancel -- not the irreversible Delete action -- holds initial focus.
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CHANNELS = new URL('../../src/js/channels.js', import.meta.url);
function channelsCode() { return readFileSync(CHANNELS, 'utf8'); }

function functionBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must be defined`);
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  assert.fail(`unterminated ${name} body`);
}

test('channels.js imports the shared accessible confirm dialog', () => {
  assert.match(channelsCode(),
    /import\s*\{\s*showConfirm\s*\}\s*from\s*['"]\.\/ui\/confirm\.js['"]/,
    'showConfirm imported from ./ui/confirm.js');
});

test('deleteChannel no longer uses the unlabelled native confirm()', () => {
  const body = functionBody(channelsCode(), 'deleteChannel');
  assert.doesNotMatch(body, /(^|[^\w.])confirm\s*\(/, 'no native confirm() call in deleteChannel');
  assert.doesNotMatch(channelsCode(), /(^|[^\w.])confirm\s*\(/, 'no native confirm() remains in the module');
});

test('deleteChannel delegates to a labelled destructive confirm with safe focus', () => {
  const body = functionBody(channelsCode(), 'deleteChannel');
  assert.match(body, /await\s+showConfirm\s*\(/, 'delegates to the accessible dialog');
  assert.match(body, /title:\s*['"]Delete channel['"]/, 'explicit labelled title');
  assert.match(body, /destructive:\s*true/, 'confirm control is marked destructive');
  assert.match(body, /focusConfirm:\s*true/, 'caller requests confirm focus; the shared dialog overrides it for destructive dialogs so Cancel holds initial focus (see ui-confirm-dialog.test.mjs)');
  assert.match(body, /confirmLabel:\s*['"]Delete channel['"]/, 'explicit confirm label');
  assert.match(body, /cancelLabel:\s*['"]Cancel['"]/, 'explicit cancel label');
  assert.match(body, /if\s*\(\s*!\s*confirmed\s*\)\s*return\s*;/,
    'cancel / Escape short-circuits the deletion');
});
