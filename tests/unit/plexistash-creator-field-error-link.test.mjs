// Regression guard for the PlexiStash creator dialog. Its inline validation
// message was announced (role="alert") but never associated with the field
// that failed: no aria-describedby link, no aria-invalid flag, and focus
// stayed on the Create button. The fix links every field to the shared error
// region, flags + focuses the offending control, and clears the flag on
// correction. Scalar source-byte assertions only; no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CREATORS = new URL('../../src/js/suite/launcher/creators.js', import.meta.url);
const src = readFileSync(CREATORS, 'utf8');

const templateStart = src.indexOf('dialog.innerHTML = `');
const templateEnd = src.indexOf('`;', templateStart);
assert.ok(templateStart >= 0 && templateEnd > templateStart, 'creator template must be present');
const template = src.slice(templateStart, templateEnd);

function tagContaining(needle) {
  const at = template.indexOf(needle);
  assert.notEqual(at, -1, needle + ' must be present in the creator template');
  const start = template.lastIndexOf('<', at);
  const end = template.indexOf('>', at);
  assert.ok(start >= 0 && end > start, needle + ' must sit inside a tag');
  return template.slice(start, end + 1);
}

const ERROR_ID = 'plexistash-creator-error';

test('the creator error region is an id-bearing alert', () => {
  const tag = tagContaining('class="plexisuite-dialog-error"');
  assert.match(tag, new RegExp('id="' + ERROR_ID + '"'));
  assert.match(tag, /role="alert"/);
});

test('each creator input points aria-describedby at the error region', () => {
  for (const name of ['title', 'url', 'target', 'file']) {
    const tag = tagContaining('data-field="' + name + '"');
    assert.match(tag, new RegExp('aria-describedby="' + ERROR_ID + '"'),
      name + ' must describe the inline error');
  }
});

test('a rejected field is flagged and focused', () => {
  assert.equal(src.includes('const fail = (message, field) => {'), true);
  assert.equal(src.includes("field.setAttribute('aria-invalid', 'true');"), true);
  assert.equal(src.includes('field.focus();'), true);
  for (const expected of [
    "fail('A title is required', dialog.querySelector('[data-field=\"title\"]'))",
    "fail('Choose a file to upload', fileInput)",
    "fail('A valid http(s) URL is required for links', dialog.querySelector('[data-field=\"url\"]'))",
    "fail('A target item id is required for shortcuts', dialog.querySelector('[data-field=\"target\"]'))",
  ]) {
    assert.equal(src.includes(expected), true, 'missing: ' + expected);
  }
});

test('invalid state is cleared on submit and on correction', () => {
  assert.equal(src.includes("dialog.querySelectorAll('[data-field]').forEach((field) => clearFieldError(field));"), true);
  assert.equal(src.includes("field.addEventListener('input', () => clearFieldError(field));"), true);
  assert.equal(src.includes("field.addEventListener('change', () => clearFieldError(field));"), true);
  assert.equal(src.includes("field?.removeAttribute('aria-invalid')"), true);
});
