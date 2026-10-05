import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../../src/js/app.js', import.meta.url), 'utf8');

// The composer used to clear `messageInput` once, unconditionally, after the
// edit/send branches. That wiped the draft even when the server refused the
// send or the edit, so the "leave the text so it can be retried" guards were
// dead code: the box emptied and, on a refused edit, stayed in edit mode with
// no text and the edit marker still set. The clear now lives on each success
// path, after the corresponding `=== null` guard.
function submitHandler() {
  const start = app.indexOf('messageForm?.addEventListener("submit"');
  assert.ok(start !== -1, 'the composer submit handler is present');
  const end = app.indexOf('} finally {', start);
  assert.ok(end !== -1, 'the submit handler has a finally');
  return app.slice(start, end);
}

test('a refused edit keeps the text and the edit marker', () => {
  assert.match(
    submitHandler(),
    /if \(edited !== null\)\s*\{\s*messageInput\.value = "";\s*delete messageInput\.dataset\.editId;/,
    'the edit buffer and editId are dropped only after the edit succeeds',
  );
});

test('a refused send does not clear the composer draft', () => {
  const body = submitHandler();
  assert.match(
    body,
    /if \(sent === null\) return;\s*\n\s*messageInput\.value = "";/,
    'the plain-send path clears only after the send succeeds',
  );
  assert.doesNotMatch(
    body,
    /messageInput\.value = "";\s*\n\s*\} finally \{/,
    'no unconditional clear runs after the send/edit branches',
  );
});
