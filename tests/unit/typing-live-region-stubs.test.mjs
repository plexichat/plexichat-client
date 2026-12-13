/**
 * UX sweep: the typing indicator must announce a stable polite status without
 * letting per-frame TYPING_START packets flood a live region. The policy now
 * lives in a dependency-free helper: a reused/clobbered region gets its polite
 * semantics re-asserted, and identical status strings are never rewritten.
 * Plain object stubs only (no happy-dom, no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TYPING_LIVE_REGION_ID,
  typingStatusText,
  hasTypingLiveRegionSemantics,
  ensureTypingLiveRegionSemantics,
  needsTypingAnnouncement,
} from '../../src/js/modules/messages/typing-live-region.js';

function fakeRegion(initialAttrs = {}, initialText = '') {
  const attrs = Object.assign(Object.create(null), initialAttrs);
  const classes = new Set(attrs._classes || []);
  delete attrs._classes;
  const writes = [];
  return {
    textContent: initialText,
    attrs,
    writes,
    classes,
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    setAttribute(k, v) { attrs[k] = String(v); writes.push(['attr', k, String(v)]); },
    classList: {
      contains(c) { return classes.has(c); },
      add(c) { classes.add(c); writes.push(['class', c]); },
    },
  };
}

const uiSource = readFileSync(
  new URL('../../src/js/modules/messages/message-ui.js', import.meta.url),
  'utf8',
);
const policySource = readFileSync(
  new URL('../../src/js/modules/messages/typing-live-region.js', import.meta.url),
  'utf8',
);

test('status copy stays stable and localizable across one, two and many typists', () => {
  assert.equal(TYPING_LIVE_REGION_ID, 'typing-live-region');
  assert.equal(typingStatusText(['Alice']), 'Alice is typing');
  assert.equal(typingStatusText(['Alice', 'Bob']), 'Alice and Bob are typing');
  assert.equal(typingStatusText(['A', 'B', 'C']), '3 people are typing');
  assert.equal(typingStatusText([]), '0 people are typing');
});

test('a clobbered or stale region is repaired to a polite live region without touching its text', () => {
  const region = fakeRegion({ id: 'typing-live-region', role: 'presentation' }, 'stale label');
  assert.equal(hasTypingLiveRegionSemantics(region), false);
  assert.equal(ensureTypingLiveRegionSemantics(region), true);
  assert.equal(region.getAttribute('role'), 'status');
  assert.equal(region.getAttribute('aria-live'), 'polite');
  assert.equal(region.getAttribute('aria-atomic'), 'true');
  assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden, never a visible bare status');
  assert.equal(region.textContent, 'stale label', 'semantics repair never announces on its own');
  assert.equal(hasTypingLiveRegionSemantics(region), true);
});

test('an already-correct region is a no-op (idempotent across frames)', () => {
  const region = fakeRegion({ role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', _classes: ['pcx-sr-only'] });
  assert.equal(hasTypingLiveRegionSemantics(region), true);
  assert.equal(ensureTypingLiveRegionSemantics(region), false);
  assert.equal(region.writes.length, 0, 'no attribute/class churn on repeat renders');
});

test('identical per-frame packets never rewrite the live region; a real change does', () => {
  const region = fakeRegion({}, '');
  assert.equal(needsTypingAnnouncement(region, 'Alice is typing'), true);
  region.textContent = 'Alice is typing';
  let writes = 0;
  for (let frame = 0; frame < 50; frame += 1) {
    if (needsTypingAnnouncement(region, 'Alice is typing')) {
      writes += 1;
      region.textContent = 'Alice is typing';
    }
  }
  assert.equal(writes, 0, '50 repeat frames produce zero additional announcements');
  assert.equal(needsTypingAnnouncement(region, 'Alice and Bob are typing'), true);
  region.textContent = 'Alice and Bob are typing';
  assert.equal(needsTypingAnnouncement(region, 'Alice and Bob are typing'), false);
  assert.equal(needsTypingAnnouncement(region, ''), true, 'clearing typists clears the status');
  assert.equal(needsTypingAnnouncement(null, 'Alice is typing'), false, 'no region: no crash, no announcement');
});

test('message UI routes typing status through the helper, not inline ad-hoc writes', () => {
  assert.equal(uiSource.includes(
    "import { typingStatusText, ensureTypingLiveRegion, needsTypingAnnouncement } from './typing-live-region.js';"), true);
  // Region creation and its semantics live in the policy module; the UI only
  // asks for the region and never builds one inline.
  assert.equal(policySource.includes('export function ensureTypingLiveRegion()'), true);
  assert.equal(policySource.includes('ensureTypingLiveRegionSemantics(region);'), true);
  assert.equal(uiSource.includes('const liveRegion = ensureTypingLiveRegion();'), true);
  assert.equal(uiSource.includes('function ensureTypingLiveRegion()'), false, 'no duplicate inline region builder');
  assert.equal(uiSource.includes('needsTypingAnnouncement(liveRegion, text)'), true);
  assert.equal(uiSource.includes("needsTypingAnnouncement(liveRegion, '')"), true);
  assert.equal(uiSource.includes('const TYPING_LIVE_REGION_ID ='), false, 'no duplicate local region id');
  assert.equal(uiSource.includes('function typingStatusText('), false, 'no duplicate local status copy');
});
