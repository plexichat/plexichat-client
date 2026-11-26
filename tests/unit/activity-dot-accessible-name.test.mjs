// Regression: every `.activity-dot` created in the server rail was an empty
// <div> that conveyed unread state only visually. With no text, no aria-hidden
// and no accessible name, assistive tech never announced that a server (or
// Home's DMs) had unread traffic. Each creation site now gives the dot an
// explicit role and accessible name; visual styling is unchanged.
//
// Assertions are scalar/boolean facts about the source text only - no
// happy-dom DOM deep-diff, which OOMs under the capped node test runner.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function source(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

function dotCreationWindows(src) {
  const lines = src.split('\n');
  const windows = [];
  lines.forEach((line, i) => {
    if (/dot\.className\s*=\s*['"]activity-dot['"]\s*;/.test(line)) {
      windows.push(lines.slice(i, i + 6).join('\n'));
    }
  });
  return windows;
}

function assertDotsNamed(rel, expectedLabel, expectedCount) {
  const windows = dotCreationWindows(source(rel));
  assert.equal(windows.length, expectedCount,
    `${rel}: expected ${expectedCount} activity-dot creation site(s)`);
  windows.forEach((window, idx) => {
    assert.equal(/setAttribute\(\s*['"]role['"]\s*,\s*['"]img['"]\s*\)/.test(window), true,
      `${rel}[${idx}]: dot exposes role=img`);
    const labelRe = new RegExp(
      `setAttribute\\(\\s*['"]aria-label['"]\\s*,\\s*['"]${expectedLabel}['"]\\s*\\)`);
    assert.equal(labelRe.test(window), true,
      `${rel}[${idx}]: dot accessible name is "${expectedLabel}"`);
  });
}

test('server activity dots expose an accessible name', () => {
  assertDotsNamed('../../src/js/modules/servers/parts/server-list.js', 'Unread messages', 1);
  assertDotsNamed('../../src/js/modules/servers/parts/server-settings-data.js', 'Unread messages', 1);
  assertDotsNamed('../../src/js/modules/servers/server-ui.js', 'Unread messages', 1);
});

test('Home direct-message activity dot exposes a DM-specific accessible name', () => {
  assertDotsNamed('../../src/js/modules/servers/parts/server-unread-create.js', 'Unread direct message', 1);
});

test('meaningful activity dots are not hidden from assistive tech', () => {
  const files = [
    '../../src/js/modules/servers/parts/server-list.js',
    '../../src/js/modules/servers/parts/server-settings-data.js',
    '../../src/js/modules/servers/parts/server-unread-create.js',
    '../../src/js/modules/servers/server-ui.js',
  ];
  files.forEach((rel) => {
    dotCreationWindows(source(rel)).forEach((window, idx) => {
      assert.equal(/aria-hidden/.test(window), false,
        `${rel}[${idx}]: meaningful dot must not be aria-hidden`);
    });
  });
});
