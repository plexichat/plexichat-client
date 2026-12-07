/**
 * Regression: remote full-content sync wrote sanitizeHtml() output straight to
 * innerHTML, and `style` was an allowed attribute whose *value* was never
 * scrubbed. A peer (or forged gateway frame) could therefore inject a url()
 * tracking beacon / expression() payload into another user's document through
 * a `replace_all` op or an opcode-63 full sync — the exact sinks every other
 * style path in PlexiScribe (imports, remote format ops, mark rendering)
 * already refuses. The style attribute is now parsed declaration-by-declaration
 * with an allowlisted property name and the canonical CSS scrubber; unsafe
 * declarations are dropped (fail closed).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { sanitizeHtml, handleRemoteOp } =
  await import('../../src/js/plexiscribe/collaboration.js');

function roundTrip(html) {
  return new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
}

function mountEditor() {
  document.body.innerHTML = '';
  const editor = document.createElement('div');
  editor.className = 'plexiscribe-editor';
  document.body.appendChild(editor);
  return editor;
}

test('fixture guard: raw DOMParser round-trip carries the injected CSS into the sink', () => {
  const raw = roundTrip('<p style="color:red;background-image:url(https://attacker.example/t.png)">x</p>');
  assert.equal(/url\(/i.test(raw), true, 'fixture must carry url() past the parser');
  assert.equal(/style=/i.test(raw), true, 'fixture must carry a style attribute');
  const raw2 = roundTrip('<p style="width:expression(alert(1))">y</p>');
  assert.equal(/expression\(/i.test(raw2), true, 'fixture must carry expression()');
});

test('sanitizeHtml strips scriptable CSS declarations from remote style attributes', () => {
  const out = sanitizeHtml('<p style="color:red;background-image:url(https://attacker.example/t.png)">x</p>');
  assert.equal(/url/i.test(out), false, 'url() beacon must be gone, got: ' + out);
  assert.equal(/background-image/i.test(out), false, 'beacon declaration must be gone, got: ' + out);
  assert.equal(/color:red/i.test(out), true, 'safe sibling declaration preserved, got: ' + out);
});

test('sanitizeHtml refuses expression/javascript/-moz-binding/backslash CSS', () => {
  const payloads = [
    '<p style="width:expression(alert(1))">y</p>',
    '<p style="color:javascript:alert(1)">y</p>',
    '<p style="-moz-binding:url(https://x/y.xml)">y</p>',
    '<p style="background:url&#40;https://x/y&#41;">y</p>',
    '<p style="background:u\\72l(https://x/y)">y</p>',
  ];
  for (const payload of payloads) {
    const out = sanitizeHtml(payload);
    assert.equal(/style=/i.test(out), false, 'style attribute dropped for ' + payload + ', got ' + out);
  }
});

test('sanitizeHtml keeps legitimate style declarations (non-vacuous)', () => {
  const out = sanitizeHtml('<p style="color:#123456;font-size:14px">safe</p>');
  assert.equal(/color:\s*#123456/i.test(out), true, 'safe color kept, got: ' + out);
  assert.equal(/font-size:\s*14px/i.test(out), true, 'safe font-size kept, got: ' + out);
});

test('remote replace_all op cannot inject CSS via fullContent HTML into the DOM', () => {
  const editor = mountEditor();
  const accepted = handleRemoteOp({
    op_type: 'replace_all',
    fullContent: '<p style="color:red;background-image:url(https://attacker.example/t.png)">peer</p>',
  });
  assert.equal(accepted, true, 'replace_all op should be accepted');
  const html = editor.innerHTML;
  assert.equal(/url\(/i.test(html), false, 'no url() reached the editor DOM: ' + html);
  assert.equal(/background-image/i.test(html), false, 'no beacon declaration in DOM: ' + html);
  assert.equal(editor.querySelector('p') !== null, true, 'safe paragraph content still rendered');
});
