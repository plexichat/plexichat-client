import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const thread = fs.readFileSync(
  new URL('../../src/js/features/thread.js', import.meta.url),
  'utf8',
);

// PlexiAPI.request resolves with ``{error}`` rather than throwing, so a thread
// action that merely awaited its call toasted success even when the server had
// refused it, and the read paths handed the error object to a renderer. Each
// action now goes through runThreadAction, which answers the error first.

/** The body of a named listener, sliced up to its closing ``});``. */
function handler(anchor) {
  const start = thread.indexOf(anchor);
  assert.ok(start !== -1, `${anchor} is present`);
  const end = thread.indexOf('});', start);
  assert.ok(end !== -1, `${anchor} has a body`);
  return thread.slice(start, end);
}

test('runThreadAction inspects the result before reporting success', () => {
  const start = thread.indexOf('async function runThreadAction(');
  assert.ok(start !== -1, 'runThreadAction is defined');
  const body = thread.slice(start, thread.indexOf('\n}', start));
  assert.match(body, /result\.error/, 'it reads the {error} result');
  assert.match(body, /return false;/, 'a refused call answers false');
  assert.match(body, /window\.showToast\(message, tone\)/, 'success is toasted only after the check');
});

test('every thread action routes through runThreadAction', () => {
  for (const [button, method] of [
    ['#thread-join-btn', 'joinThread'],
    ['#thread-leave-btn', 'leaveThread'],
    ['#thread-archive-btn', 'archiveThread'],
    ['#thread-lock-btn', 'lockThread'],
    ['#thread-delete-btn', 'deleteThread'],
  ]) {
    const body = handler(`drawer.querySelector('${button}')`);
    assert.match(
      body,
      new RegExp(`runThreadAction\\(PlexiAPI\\.${method}\\(`),
      `${button} routes its call through runThreadAction`,
    );
  }
});

test('the archived toggle checks the result before flipping', () => {
  const body = handler("pane.querySelector('#threads-archived-toggle')");
  const guard = body.indexOf('res.error');
  const flip = body.indexOf("btn.dataset.mode='archived'");
  assert.ok(guard !== -1, 'the error is read');
  assert.ok(flip !== -1 && guard < flip, 'the error is answered before the button flips');
});

test('the message list and the send path read the error result', () => {
  assert.match(
    thread,
    /const res = await PlexiAPI\.getThreadMessages\([\s\S]{0,120}?if \(res\.error\)/,
    'refreshThreadMessages answers the error before rendering',
  );
  assert.match(
    thread,
    /const res = await PlexiAPI\.sendThreadMessage\([\s\S]{0,400}?if \(res && res\.error\)/,
    'the send path answers the error',
  );
  assert.match(thread, /inp\.value = text;/, 'a refused send restores the text');
});
