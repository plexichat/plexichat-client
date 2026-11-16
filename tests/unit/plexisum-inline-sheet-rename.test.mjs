import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
window.showToast = () => {};

const {
  normalizeSheetName,
  beginInlineSheetRename,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-views.js');

function makeCtx(withTabs = true) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const sheets = [{ id: 1, name: 'Sheet1' }, { id: 2, name: 'Sheet2' }];
  if (withTabs) {
    for (const sheet of sheets) {
      const tab = document.createElement('button');
      tab.className = 'plexisum-sheet-tab';
      tab.textContent = sheet.name;
      root.appendChild(tab);
    }
  }
  let renders = 0;
  const calls = [];
  const api = {
    setStatus: () => {},
    renderSheetTabs: () => { renders += 1; },
    showPrompt: async () => 'Fallback name',
  };
  const ctx = { root, api, state: { workbookId: '1', sheets } };
  return { ctx, sheets, calls, renders: () => renders };
}

function key(el, name) {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
}

test('normalizeSheetName rejects empty and unchanged names', () => {
  assert.deepEqual(normalizeSheetName('  ', 'Sheet1'), { ok: false, reason: 'Sheet name cannot be empty.' });
  assert.deepEqual(normalizeSheetName(' Sheet1 ', 'Sheet1'), { ok: false, reason: null });
  assert.deepEqual(normalizeSheetName('  New  ', 'Sheet1'), { ok: true, name: 'New' });
});

test('inline rename shows an input on the tab and commits on Enter', async () => {
  const { ctx, sheets, calls, renders } = makeCtx();
  const rename = async (workbookId, sheetId, name) => {
    calls.push([workbookId, sheetId, name]);
    return {};
  };
  const pending = beginInlineSheetRename(ctx, sheets[0], { rename });
  const input = ctx.root.querySelector('.plexisum-inline-rename');
  assert.ok(input, 'inline editor rendered');
  assert.equal(input.value, 'Sheet1');
  assert.equal(document.activeElement, input, 'editor receives focus');

  input.value = '  Revenue  ';
  key(input, 'Enter');
  assert.equal(await pending, true);
  assert.deepEqual(calls, [['1', 1, 'Revenue']]);
  assert.equal(sheets[0].name, 'Revenue');
  assert.equal(renders(), 1, 'sheet tabs re-render after a successful rename');
  assert.equal(ctx.root.querySelector('.plexisum-inline-rename'), null, 'editor removed');
  assert.equal(ctx.root.querySelector('.plexisum-sheet-tab').style.display, '', 'tab restored');
});

test('Escape cancels the inline rename without calling the API', async () => {
  const { ctx, sheets, calls } = makeCtx();
  const pending = beginInlineSheetRename(ctx, sheets[0], {
    rename: async (...args) => { calls.push(args); return {}; },
  });
  const input = ctx.root.querySelector('.plexisum-inline-rename');
  input.value = 'Discard me';
  key(input, 'Escape');
  assert.equal(await pending, false);
  assert.equal(calls.length, 0);
  assert.equal(sheets[0].name, 'Sheet1');
  assert.equal(ctx.root.querySelector('.plexisum-sheet-tab').style.display, '');
});

test('a failed rename restores the tab and keeps the old name', async () => {
  const { ctx, sheets } = makeCtx();
  const pending = beginInlineSheetRename(ctx, sheets[0], {
    rename: async () => ({ error: { message: 'denied' } }),
  });
  const input = ctx.root.querySelector('.plexisum-inline-rename');
  input.value = 'Nope';
  key(input, 'Enter');
  assert.equal(await pending, false);
  assert.equal(sheets[0].name, 'Sheet1');
  assert.equal(ctx.root.querySelector('.plexisum-sheet-tab').style.display, '');
});

test('falls back to an in-app prompt when no tab element exists', async () => {
  const { ctx, sheets, calls } = makeCtx(false);
  const ok = await beginInlineSheetRename(ctx, sheets[1], {
    rename: async (...args) => { calls.push(args); return {}; },
  });
  assert.equal(ok, true);
  assert.deepEqual(calls[0], ['1', 2, 'Fallback name']);
});

test('sheet menu no longer uses window.prompt for rename', () => {
  const source = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /window\.prompt\(['"]Rename sheet/);
  assert.match(source, /api\.beginInlineSheetRename\(sheet\)/);
});
