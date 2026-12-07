// UX-120 regression: single-choice poll options are a radiogroup with exactly
// one tab stop. renderPoll() used `isSelected || index === 0`, so voting for a
// non-first option left two tab stops. Both the render path and the arrow-key
// selection path now derive tabindex from the active/selected index.
// Plain-stub scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  pollOptionTabStop,
  applyPollOptionTabindex,
} from '../../src/js/modules/messages/poll-roving-tabindex.js';

const stubs = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const attrStubs = (n) => Array.from({ length: n }, () => ({
  attrs: {},
  setAttribute(name, value) { this.attrs[name] = String(value); },
}));
const tabStops = (list) => list.reduce((n, s) => n + (
  ('tabIndex' in s) ? (s.tabIndex === 0 ? 1 : 0) : (s.attrs.tabindex === '0' ? 1 : 0)
), 0);

test('pollOptionTabStop derives the sole stop from the selected index', () => {
  assert.equal(pollOptionTabStop(5, 3), 3);
  assert.equal(pollOptionTabStop(5, -1), 0, 'nothing selected -> first option');
  assert.equal(pollOptionTabStop(5, 9), 0, 'out-of-range index -> first option');
  assert.equal(pollOptionTabStop(0, 0), -1, 'empty group has no tab stop');
});

test('render gives exactly one tab stop from the active flag', () => {
  const options = stubs(6);
  assert.equal(applyPollOptionTabindex(options, 4), 4);
  assert.equal(tabStops(options), 1);
  assert.equal(options[4].tabIndex, 0);
  assert.equal(options[0].tabIndex, -1);
  assert.equal(options[5].tabIndex, -1);
});

test('a selection change re-derives the single tab stop', () => {
  const options = stubs(4);
  applyPollOptionTabindex(options, 0);
  assert.equal(tabStops(options), 1);
  applyPollOptionTabindex(options, 2);
  assert.equal(tabStops(options), 1);
  assert.equal(options[0].tabIndex, -1);
  assert.equal(options[2].tabIndex, 0);
  applyPollOptionTabindex(options, -1);
  assert.equal(tabStops(options), 1);
  assert.equal(options[0].tabIndex, 0);
});

test('DOM-style attribute stubs keep one tabindex="0" after a non-first vote', () => {
  const options = attrStubs(4);
  applyPollOptionTabindex(options, 2);
  assert.equal(options.filter((o) => o.attrs.tabindex === '0').length, 1);
  assert.equal(options[2].attrs.tabindex, '0');
  assert.equal(options[0].attrs.tabindex, '-1');
  assert.equal(options[3].attrs.tabindex, '-1');
});

test('poll render and selection paths both use the derived tab stop', () => {
  const parser = readFileSync(new URL(
    '../../src/js/modules/messages/message-parser.js', import.meta.url), 'utf8');
  const messages = readFileSync(new URL(
    '../../src/js/messages.js', import.meta.url), 'utf8');
  assert.equal(parser.includes(
    "import { pollOptionTabStop } from './poll-roving-tabindex.js';"), true);
  assert.equal(parser.includes('const optionTabStop = pollOptionTabStop('), true);
  assert.equal(parser.includes('const tabIndex = index === optionTabStop ? "0" : "-1";'), true);
  assert.equal(parser.includes('isSelected || index === 0'), false,
    'no longer two tab stops when a non-first option is selected');
  assert.equal(messages.includes(
    "import { applyPollOptionTabindex } from './modules/messages/poll-roving-tabindex.js';"), true);
  assert.equal(messages.includes('applyPollOptionTabindex(pollOptionButtons, next);'), true,
    'arrow-key selection path re-derives the tab stop');
});
