import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Many modules expose legacy `window.<name>` globals for the classic-script
// surfaces (inline handlers in the HTML shells, mobile.js, websocket payloads).
// A bridge written as `window.foo = (...args) => window.foo(...args)` recurses
// until the stack blows: it looks like delegation, but the arrow function only
// ever calls itself.
//
// That is not hypothetical. window.sendFriendRequest and window.sendPersonalNote
// were both written this way, so sending a friend request from the add-friend
// modal and submitting a personal note threw before either could reach the API.
// The fix was to call the statically imported implementation instead. These
// checks keep a future "preserve the legacy Promise-returning global adapter"
// edit from reintroducing the same shape.

const SRC = fileURLToPath(new URL('../../src/js', import.meta.url));

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

// A real assignment, not a comparison: skip `==`, `===`, `!=`, `<=`, `>=` and
// compound operators (`||=`, `+=`, ...).
const ASSIGN = /(?<![=!<>+\-*/])window\.(\w+)\s*=\s*(?!=)/g;

// Slice out each assignment's right-hand side. The bodies are short arrow
// functions, so we can scan forward until the parentheses balance and the
// statement stops looking continued.
function assignmentBodies(source) {
  const lines = source.split('\n');
  const bodies = [];
  for (let i = 0; i < lines.length; i += 1) {
    ASSIGN.lastIndex = 0;
    let match;
    while ((match = ASSIGN.exec(lines[i])) !== null) {
      let body = lines[i].slice(match.index + match[0].length);
      const depth = (text) => (text.match(/\(/g) || []).length - (text.match(/\)/g) || []).length;
      let j = i;
      while (j < lines.length - 1 && j - i < 40) {
        const trimmed = body.trim();
        const continued = /(=>|[,&|=+{}])$/.test(trimmed);
        if (depth(body) <= 0 && j > i && !continued) break;
        if (depth(body) <= 0 && j === i && trimmed.endsWith(';')) break;
        j += 1;
        body += `\n${lines[j]}`;
      }
      bodies.push({ name: match[1], line: i + 1, body });
    }
  }
  return bodies;
}

test('no window global is assigned a bridge that calls itself', () => {
  const offenders = [];
  for (const file of jsFiles(SRC)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const { name, line, body } of assignmentBodies(source)) {
      if (new RegExp(`window\\.${name}\\s*\\(`).test(body)) {
        offenders.push(`${path.relative(SRC, file)}:${line} window.${name}`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `self-recursive window bridges (call the imported implementation instead):\n${offenders.join('\n')}`,
  );
});

test('the friends bridge adapters delegate to the imported implementations', () => {
  const friends = fs.readFileSync(new URL('../../src/js/friends/index.js', import.meta.url), 'utf8');

  assert.match(friends, /window\.sendFriendRequest = async \(\.\.\.args\) => sendFriendRequest\(\.\.\.args\);/);
  assert.match(friends, /window\.sendPersonalNote = async \(\.\.\.args\) => sendPersonalNote\(\.\.\.args\);/);
  // The regression shape: the wrapper calling the global it replaces.
  assert.doesNotMatch(friends, /=>\s*window\.sendFriendRequest\s*\(/);
  assert.doesNotMatch(friends, /=>\s*window\.sendPersonalNote\s*\(/);
});
