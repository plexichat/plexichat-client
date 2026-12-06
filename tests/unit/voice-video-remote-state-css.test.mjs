/**
 * `.voice-video.remote` state — token-backed tile edge regression.
 *
 * src/js/voice/session.js `_showRemoteVideo()` mounts each peer camera tile
 * with `className = 'voice-video remote'`. The committed tree had a base
 * `.voice-video` rule and mirrored `.local` / enlarged `.screen-share`
 * variants, but NO rule for the `.remote` state, so a peer tile carried no
 * edge of its own and blended into the video container. layout/user-panel.css
 * now gives the state the shell's existing --border token. Text/scalar
 * assertions only: no happy-dom DOM construction or deep object diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/user-panel.css');
const tokens = read('../../src/css/base/variables.css');
const sessionJs = read('../../src/js/voice/session.js');

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
  assert.ok(match, `${selector} not found in user-panel.css`);
  const open = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced block for ${selector}`);
}

test('the voice session emits the bare remote-video state (non-vacuity)', () => {
  assert.equal(sessionJs.includes("videoEl.className = 'voice-video remote';"), true,
    'session.js must apply the .remote state class to peer tiles');
  assert.equal(ruleFor('.voice-video').includes('border:'), false,
    'the base tile must not already carry the remote edge');
  assert.equal(ruleFor('.voice-video.local').includes('border:'), false,
    'the mirrored local tile must not carry the remote edge');
});

test('user-panel.css has a rule for the JS-applied remote state', () => {
  const rule = ruleFor('.voice-video.remote');
  assert.match(rule, /border:\s*1px solid var\(--border\)\s*;/,
    'remote tiles use the shell border token');
});

test('the cue reuses an existing design token and adds no magic colour', () => {
  assert.match(tokens, /--border\s*:/, '--border must be defined in variables.css');
  const rule = ruleFor('.voice-video.remote');
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|(?:^|[^\w-])rgb\(/i,
    'the remote rule must not introduce a magic colour value');
});

test('the base and sibling video rules stay intact', () => {
  assert.match(ruleFor('.voice-video'), /object-fit:\s*cover\s*;/);
  assert.match(ruleFor('.voice-video.local'), /transform:\s*scaleX\(-1\)\s*;/);
  assert.match(ruleFor('.voice-video.screen-share'), /width:\s*320px\s*;/);
  assert.equal(css.split('.voice-video.remote').length - 1, 1,
    'exactly one selector rule carries the remote state cue');
});
