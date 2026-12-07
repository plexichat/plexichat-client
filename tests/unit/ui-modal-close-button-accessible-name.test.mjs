// A11y regression: the icon-only `&times;` dismiss buttons in the shared modal
// helper (rate-limit dialog and AutoMod audit dialog) carried no accessible
// name -- assistive tech announced a bare "button" with no way to tell it
// closes the dialog. openModal() names only the dialog container; it never
// named these buttons. Scalar/attribute source assertions only (no DOM
// construction and no deep-diff), and they fail on the unfixed source.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../../src/js/ui/modal.js', import.meta.url), 'utf8');

const CASES = [
  { heading: 'Woah there, slow down', label: 'Close rate limit dialog' },
  { heading: 'AutoMod Audit', label: 'Close AutoMod audit dialog' },
];

for (const { heading, label } of CASES) {
  test(`shared modal close button for "${heading}" has an accessible name`, () => {
    const at = SRC.indexOf(`<h2>${heading}</h2>`);
    assert.ok(at !== -1, `heading ${heading} is present`);
    const block = SRC.slice(at, at + 300);
    assert.match(
      block,
      new RegExp(
        `<button class="close-btn" data-close aria-label="${label}" title="${label}">&times;</button>`,
      ),
      'close button carries matching aria-label and title',
    );
    assert.ok(
      !block.includes('<button class="close-btn" data-close>&times;</button>'),
      'original unlabeled close button is gone',
    );
  });
}

test('no unnamed icon-only close button remains in the shared modal helper', () => {
  const unnamed = SRC.match(/<button class="close-btn" data-close>&times;<\/button>/g) || [];
  assert.equal(unnamed.length, 0, 'every shared-modal close button is named');
});
