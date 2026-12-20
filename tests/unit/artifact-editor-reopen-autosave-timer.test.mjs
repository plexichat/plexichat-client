// The artifact editor's autosave is debounced (AUTOSAVE_MS). The timer belongs
// to the artifact that armed it, but the editor state object is reused by the
// next open: without a generation check the pending timer fired after another
// artifact was opened, serialized the REOPENED artifact and raced its own first
// save into a stale-rev 409 (whose re-base then overwrites the fresh edit with
// the server copy). openEditor() must also flush the pending save for the
// artifact being replaced instead of silently dropping it.
//
// artifact-editor.js imports CodeMirror and touches ``document`` at load, so it
// cannot be imported here; slice scheduleAutosave() out and run it against
// injected timers, the way the other source-driven editor tests do.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const editor = fs.readFileSync(
  new URL('../../src/js/artifact-editor.js', import.meta.url),
  'utf8',
);

/** Slice a top-level function out of the source by brace matching. */
function extractFunction(text, signature) {
  const start = text.indexOf(signature);
  assert.ok(start !== -1, `${signature} is present`);
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    else if (text[index] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated ${signature}`);
}

const SCHEDULE_AUTOSAVE = extractFunction(editor, 'function scheduleAutosave(');

/** Build scheduleAutosave() against a fake timer table. */
function buildSchedule(state, autosave) {
  const timers = new Map();
  let nextId = 1;
  const factory = new Function(
    'state',
    'autosave',
    'setTimeout',
    'clearTimeout',
    'AUTOSAVE_MS',
    `${SCHEDULE_AUTOSAVE}\nreturn scheduleAutosave;`,
  );
  const schedule = factory(
    state,
    autosave,
    (fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    (id) => timers.delete(id),
    1000,
  );
  return {
    schedule,
    run(id) {
      const fn = timers.get(id);
      timers.delete(id);
      fn?.();
    },
    pending: () => [...timers.keys()],
  };
}

test('a debounced autosave still fires while the same artifact stays open', () => {
  const state = { saveTimer: null, openGeneration: 3 };
  let saves = 0;
  const harness = buildSchedule(state, () => { saves += 1; });

  harness.schedule();
  harness.run(state.saveTimer);

  assert.equal(saves, 1, 'the timer saves when no reopen happened');
});

test('a debounced autosave armed before a reopen does not save the reopened artifact', () => {
  const state = { saveTimer: null, openGeneration: 1 };
  const savedFor = [];
  const harness = buildSchedule(state, () => savedFor.push(state.openGeneration));

  harness.schedule();
  const armed = state.saveTimer;
  // openEditor() for another artifact bumps the generation.
  state.openGeneration = 2;
  harness.run(armed);

  assert.deepEqual(savedFor, [], 'the stale timer does not serialize the reopened artifact');
});

test('rescheduling replaces the pending timer instead of stacking saves', () => {
  const state = { saveTimer: null, openGeneration: 1 };
  let saves = 0;
  const harness = buildSchedule(state, () => { saves += 1; });

  harness.schedule();
  const first = state.saveTimer;
  harness.schedule();

  assert.equal(harness.pending().includes(first), false, 'the first timer was cleared');
  harness.run(first);
  assert.equal(saves, 0, 'the cleared timer cannot fire');
  harness.run(state.saveTimer);
  assert.equal(saves, 1, 'the replacement timer fires once');
});

test('openEditor flushes the pending save before it replaces the editor state', () => {
  const start = editor.indexOf('function openEditor(');
  const replace = editor.indexOf('state.artifact = artifact;', start);
  assert.ok(start !== -1, 'openEditor is present');
  assert.ok(replace !== -1, 'openEditor assigns the new artifact');

  const prelude = editor.slice(start, replace);
  assert.match(prelude, /clearTimeout\(state\.saveTimer\)/, 'the pending timer is cleared');
  assert.match(prelude, /void autosave\(\)/, "the outgoing artifact's edit is flushed, not dropped");
});
