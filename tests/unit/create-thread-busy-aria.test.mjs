// UX-142 regression: the create-thread dialog's Create button showed a
// disabled state and a "Creating…" label but never exposed aria-busy, even
// though the sibling Join/Leave and reply-send handlers in the same module
// mark their in-flight controls and panel busy. The live button and dialog
// now carry aria-busy from the start of the request and both flags are
// cleared in finally, so success, refusal and thrown paths settle identically.
// Plain-stub source/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ref = process.env.UX142_THREAD_REF || 'HEAD';
const source = execFileSync(
  'git',
  ['show', `${ref}:src/js/features/thread.js`],
  { cwd: root, encoding: 'utf8', env: { ...process.env } },
);

function createBlock() {
  const start = source.indexOf('export async function showCreateThreadModal');
  assert.ok(start !== -1, 'showCreateThreadModal exists');
  const end = source.indexOf('\nexport async function openThread', start);
  assert.ok(end > start, 'function boundary exists');
  return source.slice(start, end);
}

test('create-thread submit marks the live button and dialog busy on start', () => {
  const block = createBlock();
  assert.match(
    block,
    /confirm\.disabled\s*=\s*true;\s*confirm\.textContent\s*=\s*'Creating…';/,
    'precondition: the in-flight button is disabled and relabelled',
  );
  assert.match(
    block,
    /confirm\.setAttribute\('aria-busy',\s*'true'\)/,
    'the live Create button is marked aria-busy when the request starts',
  );
  assert.match(
    block,
    /modal\?\.setAttribute\?\.\('aria-busy',\s*'true'\)/,
    'the create-thread dialog region is marked aria-busy as well',
  );
  const startAt = block.indexOf("confirm.textContent='Creating…';");
  const btnAt = block.indexOf("confirm.setAttribute('aria-busy', 'true');");
  const dlgAt = block.indexOf("modal?.setAttribute?.('aria-busy', 'true');");
  const tryAt = block.indexOf('try {', startAt);
  assert.ok(
    startAt !== -1 && btnAt > startAt && dlgAt > btnAt && tryAt > dlgAt,
    'aria-busy is applied to button and dialog before the request begins',
  );
});

test('finally clears aria-busy on button and dialog for every completion path', () => {
  const block = createBlock();
  const finallyAt = block.indexOf('finally {');
  assert.ok(finallyAt !== -1, 'a finally block exists');
  const fin = block.slice(finallyAt);
  assert.match(
    fin,
    /confirm\.removeAttribute\('aria-busy'\)/,
    'button busy flag is cleared in finally (success, refusal and throw)',
  );
  assert.match(
    fin,
    /modal\?\.removeAttribute\?\.\('aria-busy'\)/,
    'dialog busy flag is cleared in finally as well',
  );
  assert.match(
    fin,
    /confirm\.disabled\s*=\s*false;/,
    'the button is re-enabled on the same path that clears busy',
  );
  assert.equal(
    /setAttribute\('aria-busy',\s*'false'\)/.test(block),
    false,
    'busy is removed, not left behind as a "false" attribute',
  );
});
