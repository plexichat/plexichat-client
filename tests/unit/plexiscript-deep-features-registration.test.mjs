import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// plexiscript.js binds `window` at module load. Provide a minimal DOM host so
// the entry point (and every factory it registers) can be imported in Node.
const host = new Window({ url: 'http://localhost/' });
globalThis.window = host;
globalThis.document = host.document;

const { PlexiscriptManager } = await import('../../src/js/plexiscript.js');

const isFn = (v) => typeof v === 'function';

test('deep feature factories are registered in the Plexiscript editor context', () => {
  const ctx = PlexiscriptManager.getContext();
  assert.ok(ctx, 'context is exposed');

  // Each factory produced a handle under its own key in __ctx.
  assert.ok(ctx.splitViewUI && isFn(ctx.splitViewUI.toggleSplit), 'split view UI registered');
  assert.ok(ctx.debugWorkbench && isFn(ctx.debugWorkbench.open), 'debug workbench registered');
  assert.ok(ctx.quickOpenPalette && isFn(ctx.quickOpenPalette.open), 'quick open palette registered');
  assert.ok(ctx.intellisenseUX && isFn(ctx.intellisenseUX.showCompletions), 'intellisense UX registered');
  assert.ok(ctx.vcsWorkbench && isFn(ctx.vcsWorkbench.open), 'VCS workbench registered');

  // The introspectable registry lists all five and only those five.
  assert.deepEqual(Object.keys(ctx.deepFeatures).sort(), [
    'debugWorkbench',
    'intellisenseUX',
    'quickOpenPalette',
    'splitView',
    'vcsWorkbench',
  ]);
  for (const handle of Object.values(ctx.deepFeatures)) {
    assert.ok(handle && typeof handle === 'object', 'registry entry is a factory handle');
  }
});

test('existing editor entry points are wired to the deep feature factories', () => {
  const ctx = PlexiscriptManager.getContext();

  // The "-split-view" toolbar button's delegate drives the new split UI.
  assert.ok(isFn(ctx.toggleSplitView), 'split view delegate wired');
  assert.ok(isFn(ctx.renderSplitView), 'split view refresh delegate wired');

  // Ctrl+P / the quick-open toolbar button now open the recency-aware palette,
  // superseding the older basic palette (a single Quick Open feature).
  assert.ok(isFn(ctx.openQuickOpen), 'quick open delegate wired');
  assert.ok(isFn(ctx.closeQuickOpen), 'quick open close delegate wired');

  // Ctrl+Space / signature triggers route to the richer IntelliSense UX layer.
  assert.ok(isFn(ctx.showCompletions), 'completions delegate wired');
  assert.ok(isFn(ctx.showSignatureHelp), 'signature help delegate wired');

  // The IntelliSense UX factory relies on editor accessors supplied by the
  // entry point (it is otherwise DOM-independent at construction time).
  assert.ok(isFn(ctx.getContent), 'getContent supplied to intellisense UX');
  assert.ok(isFn(ctx.getCursorPosition), 'getCursorPosition supplied to intellisense UX');
});

test('public API exposes reachable entry points for the previously unreachable features', () => {
  for (const name of [
    'getContext',
    'openDebugWorkbench',
    'closeDebugWorkbench',
    'openVcsWorkbench',
    'closeVcsWorkbench',
    'openQuickOpenPalette',
    'toggleSplitView',
    'showIntellisenseCompletions',
  ]) {
    assert.ok(isFn(PlexiscriptManager[name]), `${name} exposed on manager`);
  }
});
