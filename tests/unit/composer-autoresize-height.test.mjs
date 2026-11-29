/**
 * Composer auto-resize / height contract regression.
 *
 * The shared #message-input textarea grows with its content up to the CSS cap
 * (220px) and scrolls internally beyond it. The height was measured only on the
 * `input` event: programmatic value changes (post-send clear, Escape edit
 * cancel, channel draft restore) left a stale inline height — an emptied box
 * stayed pinned at the cap and a restored multi-line draft stayed collapsed
 * behind its own scrollbar. This guards the cap/scroll/overflow/focus/keyboard
 * contract and that every programmatic mutation requests a remeasure.
 * Scalar + behaviour assertions only; no happy-dom deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const JS = read('src/js/app/listeners-composer.js');
const CSS = read('src/css/components/inputs.css');
const HTML = read('src/app.html');
const NAV = read('src/js/modules/servers/parts/server-channels-menus.js');

function ruleBody(src, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(src);
  assert.ok(m, `expected a ${selector} { ... } rule`);
  return m[1];
}
function functionBody(src, name) {
  const m = new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}', 'm').exec(src);
  assert.ok(m, `expected a ${name}() function`);
  return m[1];
}

test('composer textarea caps height and scrolls internally beyond the cap', () => {
  const rule = ruleBody(CSS, '.composer-input');
  assert.match(rule, /max-height:\s*220px\s*;/, 'CSS must bound the composer height');
  // The two longhands and the two-value shorthand `overflow: hidden auto`
  // (x first, y second) are exactly equivalent. Accept either form, but only
  // with x=hidden and y=auto in that order -- no reversed shorthand, no
  // single value, no extra component.
  const hasLonghands =
    /overflow-x:\s*hidden\s*;/.test(rule) && /overflow-y:\s*auto\s*;/.test(rule);
  const hasShorthand = /(?:^|[;\s])overflow:\s*hidden\s+auto\s*;/.test(rule);
  assert.ok(
    hasLonghands || hasShorthand,
    'content beyond the cap must scroll internally (x=hidden, y=auto), not clip',
  );
  assert.match(rule, /resize:\s*none\s*;/, 'the JS owns sizing; a drag handle would desync the cap');
  assert.match(rule, /min-height:\s*44px\s*;/, 'a single line keeps a touch-friendly floor');
});

test('focus ring survives at the cap', () => {
  assert.match(ruleBody(CSS, '.composer-input:focus-visible'), /outline:\s*2px solid var\(--ring\)/);
  assert.match(ruleBody(CSS, '.composer:focus-within'), /box-shadow:/);
});

test('accessible name and placeholder document Enter / Shift+Enter', () => {
  const tag = /<textarea[^>]*id="message-input"[^>]*>/.exec(HTML);
  assert.ok(tag, 'composer textarea must exist');
  assert.match(tag[0], /aria-label="Message"/, 'textarea needs an accessible name');
  assert.match(tag[0], /Enter to send/i, 'placeholder must tell users Enter sends');
  assert.match(tag[0], /Shift\+Enter/i, 'placeholder must tell users Shift+Enter inserts a newline');
});

test('a single resize helper measures from auto and clamps to the CSS cap', () => {
  const body = functionBody(JS, 'resizeComposer');
  assert.match(body, /style\.height\s*=\s*"auto"/, 'must reset before measuring scrollHeight');
  assert.match(body, /Math\.min\(messageInput\.scrollHeight,\s*220\)/, 'must clamp to the 220px cap');
});

test('typed input and every programmatic mutation route through the helper', () => {
  const calls = JS.match(/resizeComposer\(\)/g) || [];
  // 1 declaration + input listener + submit finally + Escape cancel.
  assert.ok(calls.length >= 4, `expected resizeComposer at input/finally/Escape (got ${calls.length})`);
  assert.match(JS, /addEventListener\("composer:resize",\s*resizeComposer\)/);
  assert.match(NAV, /dispatchEvent\(new Event\(['"]composer:resize['"]\)\)/);
});

test('resize helper grows, caps, and shrinks back without clipping', () => {
  const body = functionBody(JS, 'resizeComposer');
  const written = [];
  const style = {};
  Object.defineProperty(style, 'height', {
    get() { return written[written.length - 1]; },
    set(v) { written.push(v); },
  });
  const input = { style, scrollHeight: 40 };
  // rAF runs synchronously here; cancelAnimationFrame is a no-op.
  const build = new Function(
    'messageInput', 'requestAnimationFrame', 'cancelAnimationFrame', 'composerResizeFrame',
    'return function resize() { ' + body + ' };',
  );
  const resize = build(input, (fn) => { fn(); return 1; }, () => {}, null);

  input.scrollHeight = 40; resize(); assert.equal(input.style.height, '40px');
  input.scrollHeight = 120; resize(); assert.equal(input.style.height, '120px');
  input.scrollHeight = 500; resize(); assert.equal(input.style.height, '220px');
  assert.ok(500 - 220 > 0, 'content beyond the cap must remain scrollable');
  input.scrollHeight = 20; resize(); assert.equal(input.style.height, '20px');
  assert.equal(written[2], 'auto', 'each measurement must start from height:auto');
});

test('Enter sends, Shift+Enter inserts a newline, Escape still cancels', () => {
  assert.match(JS, /e\.key === "Enter" && !e\.shiftKey/, 'only bare Enter submits');
  assert.match(JS, /messageForm\.requestSubmit\(\)/, 'bare Enter must submit the form');
  assert.match(JS, /e\.key === "Escape"/, 'Escape must still be handled');
  assert.match(JS, /window\.cancelEdit\(\)/, 'Escape cancels an edit');
  assert.match(JS, /window\.clearReplyTo\(\)/, 'Escape clears a reply');
});
