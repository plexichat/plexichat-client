/**
 * A11y regression: icon-only `&times;` dismiss controls in the media/message
 * modals carried no accessible name. openModal() names the dialog container
 * but never names these buttons, so assistive tech announced a bare "button".
 * Scalar source/attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMessageUiSource } from './helpers/message-ui-source.mjs';

function src(rel) {
  return readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

const CASES = [
  {
    file: 'src/js/members.js',
    heading: '<h2 id="role-modal-title">Manage Roles</h2>',
    label: 'Close manage roles dialog',
  },
  {
    file: 'src/js/modules/messages/message-ui-search.js',
    heading: '<h2>Search Messages</h2>',
    label: 'Close message search dialog',
  },
  {
    file: 'src/js/modules/messages/message-ui-dialogs.js',
    heading: '<h2>Report Content</h2>',
    label: 'Close report content dialog',
  },
  {
    file: 'src/js/modules/messages/message-ui-dialogs.js',
    heading: '<h2>Message Read By</h2>',
    label: 'Close message readers dialog',
  },
];

for (const { file, heading, label } of CASES) {
  test(`${file}: dismiss button after "${heading}" is named`, () => {
    const text = src(file);
    const at = text.indexOf(heading);
    assert.notEqual(at, -1, `heading not present: ${heading}`);
    const block = text.slice(at, at + 500);
    assert.match(
      block,
      new RegExp(`<button class="close-btn" data-close aria-label="${label}" title="${label}">&times;</button>`),
      'close button must carry matching aria-label and title',
    );
    assert.ok(!block.includes('<button class="close-btn" data-close>&times;</button>'),
      'unnamed close button must be gone');
  });
}

test('no unnamed icon-only close button remains in the patched surfaces', () => {
  const surfaces = [
    ['src/js/members.js', src('src/js/members.js')],
    ['src/js/modules/messages/message-ui*.js', readMessageUiSource()],
  ];
  for (const [file, text] of surfaces) {
    const unnamed = text.match(/<button class="close-btn" data-close>&times;<\/button>/g) || [];
    assert.equal(unnamed.length, 0, `${file} still has an unnamed dismiss button`);
  }
});
