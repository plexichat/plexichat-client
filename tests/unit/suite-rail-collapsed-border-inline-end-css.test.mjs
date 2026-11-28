/**
 * UI-220: the collapsed nav-rail divider uses a logical border property.
 *
 * `.suite-frame.suite-rail-collapsed .suite-rail` is the collapsed state of
 * the app navigation rail. It already zeroes its inline padding via the
 * logical `padding-inline: 0`, but still removed the rail's inner divider
 * with the physical `border-right: 0`. `border-inline-end` resolves to the
 * right edge in LTR (appearance unchanged) and to the left in RTL, matching
 * a mirrored rail. Scalar string assertions only; CSS is read from committed
 * HEAD blobs via `git cat-file` (no happy-dom, no DOM deep-diff).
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
    env,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', '-p', `${HEAD}:${rel}`);

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleBody(source, selector) {
  const marker = selector + ' {';
  const at = source.indexOf(marker);
  assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
  const open = source.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced block for ${selector}`);
}

const CSS = committed('src/css/layout/suite-shell.css');
const COLLAPSED = '.suite-frame.suite-rail-collapsed .suite-rail';
const BASE = '.suite-rail';

test('collapsed rail zeroes its inline-end border with a logical property', () => {
  const rule = ruleBody(CSS, COLLAPSED);
  assert.match(rule, /border-inline-end:\s*0\s*;/,
    'logical border-inline-end replaces the physical border-right');
  assert.doesNotMatch(rule, /border-right\s*:/,
    'the collapsed rule no longer uses a physical right border');
  assert.match(rule, /padding-inline:\s*0\s*;/,
    'the sibling logical padding declaration is preserved');
});

test('collapsed rule still hides the rail and overrides the LTR base divider', () => {
  const rule = ruleBody(CSS, COLLAPSED);
  assert.match(rule, /width:\s*0\s*;/, 'rail still collapses to zero width');
  assert.match(rule, /overflow:\s*hidden\s*;/, 'rail still clips its contents');
  const base = ruleBody(CSS, BASE);
  assert.match(base, /border-right:\s*1px solid var\(--border\)\s*;/,
    'the LTR base divider is unchanged, so appearance is preserved');
  assert.equal(CSS.indexOf(COLLAPSED + ' {') > CSS.indexOf(BASE + ' {'), true,
    'the collapsed rule remains the later, higher-specificity override');
});
