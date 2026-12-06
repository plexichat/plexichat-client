import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Snowflake IDs exceed Number.MAX_SAFE_INTEGER, so passing one through
// Number()/parseInt() silently rounds it onto a different entity. The Stash
// upload/save paths and the Sum share dialog previously did exactly that with
// collection_id / subject_id, addressing the wrong collection or user.

function read(rel) {
  return fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
}

// These paths used to be single files; the code now lives in a directory of
// modules, so the assertions read the whole directory rather than one stub.
function readDir(rel) {
  const out = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, current));
      else if (entry.name.endsWith('.js')) {
        out.push(fs.readFileSync(new URL(entry.name, current), 'utf8'));
      }
    }
  };
  walk(new URL(rel, import.meta.url));
  return out.join('\n');
}

const stashUpload = read('../../src/js/suite/apps/plexistash/upload.js');
const stashWorkspace = read('../../src/js/suite/apps/plexistash/workspace.js');
const launcher = readDir('../../src/js/suite/launcher/');
const sumWorkspace = readDir('../../src/js/suite/apps/plexisum/workspace/');

test('stash upload keeps the collection id as a string', () => {
  assert.doesNotMatch(stashUpload, /Number\(\s*rawId\s*\)/);
  assert.doesNotMatch(stashUpload, /Number\(\s*collectionId\s*\)/);
  assert.match(stashUpload, /collectionId\s*=\s*String\(rawId\)/);
});

test('stash workspace save sends the collection id as a string', () => {
  assert.doesNotMatch(stashWorkspace, /Number\(\s*collectionValue\s*\)/);
  assert.match(stashWorkspace, /String\(collectionValue\)/);
});

test('stash creator dialog sends the collection id as a string', () => {
  assert.doesNotMatch(launcher, /Number\(\s*collectionId\s*\)/);
  assert.match(launcher, /collection_id:[\s\S]{0,120}?String\(collectionId\)/);
});

test('sum share dialog keeps the subject id as a string', () => {
  assert.doesNotMatch(sumWorkspace, /Number\(\s*userId\.value\s*\)/);
  assert.match(sumWorkspace, /userId\.type\s*=\s*'text'/);
  assert.match(sumWorkspace, /subjectId\s*=\s*String\(userId\.value\)/);
});
