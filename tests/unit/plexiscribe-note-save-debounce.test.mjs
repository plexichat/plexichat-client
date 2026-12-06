// Per-keystroke PlexiScribe note (footnote/endnote) edits used to call
// persistSnapshot(true) — a full document serialize plus an artifact update —
// on every `input` event. These tests pin the bounded debounce that replaces
// that write storm, its max-wait cap, the unload/switch flush, and the
// cross-user / cross-document isolation of a queued write.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  createNoteSaveQueue,
  NOTE_SAVE_DEBOUNCE_MS,
  NOTE_SAVE_MAX_WAIT_MS,
} = await import('../../src/js/plexiscribe/note-save-queue.js');

// Deterministic fake clock/scheduler: no wall-clock sleeping, exact timers.
function harness() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  let writes = 0;
  let owner = 'alice';
  let artifactId = 42;
  const queue = createNoteSaveQueue({
    write: () => { writes += 1; },
    ownerOf: () => ({ owner, artifactId }),
    schedule: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    cancel: (id) => { timers.delete(id); },
    now: () => now,
    debounceMs: NOTE_SAVE_DEBOUNCE_MS,
    maxWaitMs: NOTE_SAVE_MAX_WAIT_MS,
  });
  function tick(ms) {
    const target = now + ms;
    for (;;) {
      let due = null;
      for (const [id, t] of timers) {
        if (t.at <= target && (due === null || t.at < due.at)) due = { id, ...t };
      }
      if (!due) break;
      now = due.at;
      timers.delete(due.id);
      due.fn();
    }
    now = target;
  }
  return {
    queue,
    tick,
    get writes() { return writes; },
    setOwner(v) { owner = v; },
    setArtifact(v) { artifactId = v; },
  };
}

test('a burst of keystrokes collapses to a single draft write', () => {
  const h = harness();
  // 60 keys typed in quick succession (every 20ms) inside the debounce window.
  for (let i = 0; i < 60; i += 1) {
    h.queue.scheduleWrite();
    h.tick(20);
  }
  assert.equal(h.writes, 0, 'no write fires while keys keep arriving');
  h.tick(NOTE_SAVE_DEBOUNCE_MS);
  assert.equal(h.writes, 1, '60 per-keystroke writes become one after the quiet window');
});

test('continuous typing is bounded by the max-wait cap (no starvation)', () => {
  const h = harness();
  // One key every 100ms for 3s (longer than the 2s max wait): a plain
  // resetting debounce would never fire; the bounded queue must persist.
  for (let i = 0; i < 30; i += 1) {
    h.queue.scheduleWrite();
    h.tick(100);
  }
  assert.ok(h.writes >= 1, 'a write landed while the typist never paused');
  assert.ok(h.writes <= 2, `max wait capped the writes (got ${h.writes})`);
});

test('after a quiet window a fresh edit starts a new write window', () => {
  const h = harness();
  h.queue.scheduleWrite();
  h.tick(NOTE_SAVE_DEBOUNCE_MS);
  assert.equal(h.writes, 1);
  h.queue.scheduleWrite();
  h.tick(NOTE_SAVE_DEBOUNCE_MS);
  assert.equal(h.writes, 2, 'the next burst gets its own coalesced write');
});

test('flush on unload/switch persists a queued write immediately', () => {
  const h = harness();
  h.queue.scheduleWrite();
  assert.equal(h.writes, 0);
  assert.equal(h.queue.flush(), true, 'flush reports it issued a write');
  assert.equal(h.writes, 1);
  assert.equal(h.queue.flush(), false, 'nothing left to flush');
  assert.equal(h.writes, 1);
});

test('an account switch drops a queued write from the previous user', () => {
  const h = harness();
  h.queue.scheduleWrite(); // queued by alice
  h.setOwner('bob');
  assert.equal(h.queue.flush(), false, 'stale write is dropped, not written');
  assert.equal(h.writes, 0, "alice's note text never reaches bob's session");
  h.queue.scheduleWrite(); // queued by bob
  h.setOwner('bob');
  h.tick(NOTE_SAVE_DEBOUNCE_MS);
  assert.equal(h.writes, 1, "bob's own write still lands");
});

test('a document switch drops a queued write from the previous artifact', () => {
  const h = harness();
  h.queue.scheduleWrite(); // queued for artifact 42
  h.setArtifact(99);
  h.tick(NOTE_SAVE_DEBOUNCE_MS);
  assert.equal(h.writes, 0, 'the timer does not write the other artifact');
  h.queue.scheduleWrite();
  h.tick(NOTE_SAVE_DEBOUNCE_MS);
  assert.equal(h.writes, 1, 'a write for the current artifact lands');
});

test('the notes UI coalesces real per-keystroke edits into one write', async () => {
  // Minimal fake globals so the module-level unload binding is a no-op; no DOM
  // library needed because the notes UI only touches the injected delegates.
  globalThis.window = { addEventListener() {}, PLEXICHAT_NOTE_SAVE_FLUSH_BOUND: true };
  globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
  globalThis.AppState = { currentUser: { id: 7 } };
  const { createNotesUi } = await import('../../src/js/plexiscribe/notes-ui.js');
  const state = { artifactId: 42, readOnly: false, dirty: false };
  let writes = 0;
  const sup = { setAttribute() {} };
  const ctx = {
    MODAL_ID: 'plexiscribe-modal',
    state,
    $: () => null,
    emitGranularOps() {},
    pushUndoSnapshot() {},
    persistSnapshot() { writes += 1; },
    editorRoot: () => ({ querySelector: () => sup }),
  };
  const ui = createNotesUi(ctx);
  for (let i = 0; i < 30; i += 1) ui.updateNoteText('n1', 'text ' + i);
  assert.equal(writes, 0, '30 input events issue no immediate writes');
  assert.equal(ui.flushNoteSaves(), true, 'switch/unload flush issues the write');
  assert.equal(writes, 1, 'the whole burst is one batched write');
});

test('source invariants pin the wiring of the debounced note writer', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/notes-ui.js', import.meta.url),
    'utf8',
  );
  const closeSrc = fs.readFileSync(
    new URL('../../src/js/plexiscribe.js', import.meta.url),
    'utf8',
  );
  const updateNoteText = src.slice(
    src.indexOf('function updateNoteText('),
    src.indexOf('function deleteNote('),
  );
  assert.match(
    updateNoteText,
    /noteSaveQueue\.scheduleWrite\(\)/,
    'note body edits queue a debounced write instead of writing per keystroke',
  );
  assert.doesNotMatch(
    updateNoteText,
    /persistSnapshot\(true\)/,
    'no forced full-document write remains in the per-keystroke path',
  );
  assert.match(src, /function flushNoteSaves\(\)/, 'a switch/unload flush is exposed');
  assert.match(
    src,
    /window\.addEventListener\("pagehide", flushActive\)/,
    'queued writes are flushed on unload',
  );
  assert.match(
    src,
    /document\.addEventListener\("visibilitychange"/,
    'queued writes are flushed when the tab is hidden',
  );
  assert.match(
    src,
    /noteSaveOwner\(\)/,
    'queued writes are tagged with the signed-in account',
  );
  assert.match(
    closeSrc,
    /__ctx\.flushNoteSaves\(\)/,
    'closing/switching a document flushes its queued note write',
  );
});
