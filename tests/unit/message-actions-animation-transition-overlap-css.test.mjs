/**
 * UI-222: the Next-theme message-action toolbar had a `transition` on the same
 * two properties that the `actions-pop` keyframes animate on hover/focus.
 *
 * `actions-pop` (features/messages.css) drives opacity and transform, and the
 * reveal rule animates it. `body.theme-next .message-actions` additionally
 * tweened opacity and transform, so the tween fought the animation. The tween
 * is gone; the resting/hover paint and the entrance animation are unchanged.
 * Sibling animated elements (e.g. `.typing-dots span`) rely on animation alone.
 *
 * Stylesheets are read from committed HEAD blobs with `git cat-file`.
 * String/scalar stylesheet assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
  return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
    env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const NEXT = strip(committed('src/css/themes/next.css'));
const MESSAGES = strip(committed('src/css/features/messages.css'));

/** Body of the balanced `{ ... }` block whose opening brace follows `literal`. */
function ruleBody(source, literal) {
  const at = source.indexOf(literal);
  assert.notEqual(at, -1, 'missing rule: ' + literal);
  const open = source.indexOf('{', at);
  assert.notEqual(open, -1, 'missing opening brace: ' + literal);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail('unbalanced block: ' + literal);
}

const REST = 'body.theme-next .message-actions {';
const HOVER = 'body.theme-next .message:hover .message-actions {';

test('non-vacuity: actions-pop drives the two properties that used to be tweened', () => {
  const reveal = ruleBody(MESSAGES, '.message:hover .message-actions,');
  assert.match(reveal, /animation:\s*actions-pop\b/);
  const frames = ruleBody(MESSAGES, '@keyframes actions-pop {');
  const from = ruleBody(frames, 'from');
  const to = ruleBody(frames, 'to');
  assert.match(from, /opacity:\s*0\b/);
  assert.match(to, /opacity:\s*1\b/);
  assert.match(from, /transform:\s*translateY\(4px\)/);
  assert.match(to, /transform:\s*none\b/);
});

test('the toolbar no longer transitions the animation-driven properties', () => {
  const rest = ruleBody(NEXT, REST);
  assert.doesNotMatch(rest, /transition\s*:/,
    'no transition may compete with the actions-pop animation');
  const hover = ruleBody(NEXT, HOVER);
  assert.match(hover, /opacity:\s*1\s*;/);
  assert.match(hover, /transform:\s*translateY\(0\)\s*;/);
});

test('resting paint and entrance animation are unchanged', () => {
  const rest = ruleBody(NEXT, REST);
  assert.match(rest, /opacity:\s*0\s*;/);
  assert.match(rest, /transform:\s*translateY\(-2px\)\s*;/);
  assert.match(rest, /background:\s*var\(--bg-elevated\)\s*;/);
  assert.match(rest, /border:\s*1px solid var\(--border\)\s*;/);
  assert.match(rest, /box-shadow:\s*var\(--shadow-menu\)\s*;/);
  assert.match(ruleBody(MESSAGES, '.message:hover .message-actions,'),
    /animation:\s*actions-pop\s+var\(--dur\)\s+var\(--ease-spring\)\s*;/);
});

test('sibling animated elements avoid the overlap', () => {
  const typing = ruleBody(MESSAGES, '.typing-dots span {');
  assert.match(typing, /animation:\s*typingBounce\b/);
  assert.doesNotMatch(typing, /transition\s*:/);
});
