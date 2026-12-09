import test from 'node:test';
import assert from 'node:assert/strict';

const { getFocusable } = await import('../../src/js/suite/apps/plexistash/focus-trap.js');

// Plain-object stubs only: getFocusable filters by disabled / aria-hidden /
// closest('[hidden]') / closest('[inert]') and, with no offsetParent
// reported, treats the node as layout-visible. No DOM deep-diff.
function stub(id, { ownHidden = false, inAriaHidden = false, inHidden = false } = {}) {
  return {
    id,
    disabled: false,
    getAttribute(name) {
      return name === 'aria-hidden' && ownHidden ? 'true' : null;
    },
    closest(selector) {
      if (selector === '[aria-hidden="true"]' && inAriaHidden) return { id: `${id}-ancestor` };
      if (selector === '[hidden]' && inHidden) return { id: `${id}-ancestor` };
      return null;
    },
  };
}

function rootWith(items) {
  return { querySelectorAll: () => items };
}

test('getFocusable skips controls inside an aria-hidden subtree', () => {
  const visible = stub('visible');
  const buried = stub('buried', { inAriaHidden: true });
  const focusables = getFocusable(rootWith([visible, buried]));
  assert.equal(focusables.length, 1);
  assert.equal(focusables[0].id, 'visible');
});

test('getFocusable still skips own aria-hidden and hidden-ancestor controls', () => {
  const visible = stub('visible');
  const own = stub('own-hidden', { ownHidden: true });
  const hiddenAncestor = stub('hidden-ancestor', { inHidden: true });
  const focusables = getFocusable(rootWith([visible, own, hiddenAncestor]));
  assert.equal(focusables.length, 1);
  assert.equal(focusables[0].id, 'visible');
});
