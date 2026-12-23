import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(
  new URL('../../src/js/app/listeners-composer.js', import.meta.url),
  'utf8',
);
const cloud = fs.readFileSync(
  new URL('../../src/js/friends/notes/cloud.js', import.meta.url),
  'utf8',
);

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
  const body = submitHandler();
  const editStart = body.indexOf('if (editId) {');
  assert.ok(editStart !== -1, 'the edit branch is present');
  const editBranch = body.slice(editStart, body.indexOf('} else {', editStart));
  assert.match(editBranch, /if \(edited !== null\) \{/, 'the clear is guarded by the edit result');
  assert.match(
    editBranch,
    /if \(String\(messageInput\.dataset\.editId \?\? ""\) === String\(editId\)\) \{\s*delete messageInput\.dataset\.editId;\s*\}/,
    'only the editId this submit owned is dropped',
  );
  assert.match(
    editBranch,
    /settleSentDraft\(submittedValue, sendDraftChannelId\);/,
    'the submitted draft is settled after the edit succeeds',
  );
  assert.doesNotMatch(
    body.slice(0, body.indexOf('if (edited !== null)')),
    /delete messageInput\.dataset\.editId/,
    'the edit marker is never dropped before the edit succeeds',
  );
});

test('a refused send does not clear the composer draft', () => {
  const body = submitHandler();
  assert.match(
    body,
    /if \(sent === null\) return;\s*\n\s*settleSentDraft\(submittedValue, sendDraftChannelId\);/,
    'the plain-send path clears only after the send succeeds',
  );
  assert.doesNotMatch(
    body,
    /messageInput\.value = "";\s*\n\s*\} finally \{/,
    'no unconditional clear runs after the send/edit branches',
  );
});

test('sendPersonalNote reports a refusal with null', () => {
  assert.match(
    cloud,
    /Failed to update note:[\s\S]{0,120}?return null;/,
    'a refused edit reports null',
  );
  assert.match(
    cloud,
    /Failed to save note:[\s\S]{0,120}?return null;/,
    'a refused send reports null',
  );
});

test('a refused personal note keeps the draft', () => {
  const body = submitHandler();
  assert.match(
    body,
    /const saved = await window\.sendPersonalNote\(content\);/,
    'the notes branch inspects the save result',
  );
  assert.match(body, /if \(saved === null\) return;/, 'a refused note keeps the draft');
});

test('a failed upload batch keeps the files queued', () => {
  const body = submitHandler();
  assert.match(
    body,
    /if \(results\.length === 0\) \{[\s\S]{0,200}?return;/,
    'an all-failed upload batch returns before clearing the queue',
  );
  assert.match(
    body,
    /if \(sent === null\) \{\s*uploadStatus\?\.remove\(\);\s*return;\s*\}\s*settleSentDraft\(submittedValue, sendDraftChannelId\);/,
    'a failed send keeps the draft and the file queue for a retry',
  );
  // A successful send drops only the files it carried: a file queued while the
  // upload was in flight is not in `results`, so it must stay previewed for the
  // next message instead of being discarded with the whole queue.
  assert.match(
    body,
    /const sentFiles = new Set\(results\.map\(\(res\) => res\.file\)\.filter\(Boolean\)\);\s*AppState\.pendingAttachments = \(AppState\.pendingAttachments \|\| \[\]\)\.filter\(\s*\(file\) => !sentFiles\.has\(file\),?\s*\);/,
    'the attachment queue is pruned to the files that were sent',
  );
});
