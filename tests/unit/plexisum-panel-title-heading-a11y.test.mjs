// Accessibility regression (WCAG 1.3.1 / 2.4.6): the shared PlexiSum workspace
// panel is a role="dialog" whose visible title is the <strong> element in
// .plexisum-panel-head. That span carried no heading semantics, so a
// screen-reader user could not reach the panel title via the document's
// heading list. This assertion is scalar/boolean only: it reads role/tag/
// aria-level off the visible title element, with no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
window.showToast = () => {};

const { installFeaturePanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-features.js');

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {};
  installFeaturePanels({ state: { title: 'Report' }, root, api });
  return { root, api };
}

test('PlexiSum workspace panel exposes its visible title as a heading', () => {
  const { root, api } = makeCtx();
  const { panel } = api.makePanel('Chart wizard');
  assert.equal(panel.getAttribute('role'), 'dialog', 'panel is a dialog');

  const title = panel.querySelector('.plexisum-panel-head strong');
  assert.ok(title, 'visible panel title element exists');
  assert.equal(title.textContent, 'Chart wizard', 'title text preserved');

  const tag = title.tagName.toLowerCase();
  const role = title.getAttribute('role');
  const nativeHeading = /^h[2-6]$/.test(tag);
  const explicitHeading = role === 'heading';
  assert.equal(
    nativeHeading || explicitHeading,
    true,
    `panel title is a heading (tag=${tag}, role=${role})`,
  );

  let level = Number(title.getAttribute('aria-level'));
  if (!level && nativeHeading) level = Number(tag[1]);
  assert.ok(
    level >= 2 && level <= 6,
    `panel title has an appropriate aria-level (got ${title.getAttribute('aria-level')})`,
  );

  assert.ok(root.contains(panel), 'panel still mounted in the workspace root');
});
