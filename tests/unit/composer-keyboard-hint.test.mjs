import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Regression: the composer maps Enter -> send and Shift+Enter -> newline
// (Slack-style), but the only user-facing text near the field was the bare
// placeholder "Type a message...". Nothing told a user how to insert a line
// break, so someone used to Enter-for-newline could send a half-written
// message with no way to have discovered the behaviour beforehand. The
// keyboard hint must be present in the textarea's placeholder so it is
// visible without hovering a tooltip or reading source.
const html = fs.readFileSync(
  new URL('../../src/app.html', import.meta.url),
  'utf8',
);

const textareaTag = html.match(/<textarea[^>]*id="message-input"[^>]*>/);
assert.equal(Boolean(textareaTag), true, 'the composer textarea exists');

const placeholderAttr = textareaTag[0].match(/placeholder="([^"]*)"/);
assert.equal(Boolean(placeholderAttr), true, 'the composer textarea has a placeholder');
const placeholder = placeholderAttr[1];

test('composer placeholder documents Enter to send and Shift+Enter for a new line', () => {
  assert.equal(
    /enter to send/i.test(placeholder),
    true,
    `placeholder should tell users Enter sends the message (got: "${placeholder}")`,
  );
  assert.equal(
    /shift\s*\+\s*enter/i.test(placeholder),
    true,
    `placeholder should tell users Shift+Enter inserts a new line (got: "${placeholder}")`,
  );
});
