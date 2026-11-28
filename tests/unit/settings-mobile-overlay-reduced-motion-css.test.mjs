/**
 * Reduced-motion coverage for the settings drawer's dimming backdrop.
 *
 * `responsive.css` gives `body.settings-page.mobile-layout .mobile-overlay`
 * the same 0.25s opacity tween as the settings sidebar it accompanies; both
 * are toggled together by settings-page.js / settings/navigation.js. The
 * existing reduced-motion guard named only the drawer, so reduced-motion
 * users got an instant panel behind a still-fading backdrop. Require a
 * selector-scoped duration clamp for the backdrop too, leaving the .active
 * end state and all normal-motion rules untouched.
 *
 * Stylesheet text is read from a committed blob (not the dirty working tree).
 * Set UI243_CSS_REF to a ref to check an older revision.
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

const REF = process.env.UI243_CSS_REF || 'HEAD';
const CSS = git('cat-file', 'blob', REF + ':src/css/utilities/responsive.css')
  .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));

const SELECTOR = 'body.settings-page.mobile-layout .mobile-overlay';
const SIBLING = 'body.settings-page.mobile-layout .settings-sidebar';
const REDUCED = '@media (prefers-reduced-motion: reduce)';

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
  const open = source.indexOf('{', from);
  assert.notEqual(open, -1, 'expected an opening brace');
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail('unterminated block');
}

/** Body of an exact `selector { ... }` rule inside `source`. */
function ruleBody(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
  return match ? match[1] : null;
}

function reducedBlocks() {
  const blocks = [];
  let from = 0;
  while (true) {
    const at = CSS.indexOf(REDUCED, from);
    if (at === -1) break;
    blocks.push(blockBody(CSS, at));
    from = at + REDUCED.length;
  }
  return blocks;
}

const baseBody = ruleBody(CSS, SELECTOR);
const activeBody = ruleBody(CSS, `${SELECTOR}.active`);
const guardBodies = reducedBlocks()
  .map((block) => ruleBody(block, SELECTOR))
  .filter(Boolean);
const siblingGuards = reducedBlocks()
  .map((block) => ruleBody(block, SIBLING))
  .filter(Boolean);

test('the settings backdrop is a real one-shot opacity tween', () => {
  assert.ok(baseBody, `expected an exact \`${SELECTOR} { ... }\` rule`);
  assert.ok(activeBody, 'expected the .active end state');

  const transition = /transition\s*:\s*([^;]+);/i.exec(baseBody);
  assert.ok(transition, 'the backdrop has no transition');
  assert.match(transition[1], /\bopacity\b/i, 'the tween must be opacity');
  assert.match(transition[1], /0\.25s\b/, 'the tween lasts 250ms');

  assert.match(baseBody, /opacity\s*:\s*0\s*;/i, 'resting backdrop is transparent');
  assert.match(activeBody, /opacity\s*:\s*1\s*;/i, '.active backdrop is opaque');
  assert.match(activeBody, /pointer-events\s*:\s*auto\s*;/i, '.active backdrop is dismissible');
});

test('reduced motion clamps the backdrop as well as its sibling drawer', () => {
  assert.equal(
    siblingGuards.length,
    1,
    'the existing drawer guard must remain intact',
  );
  assert.equal(
    guardBodies.length,
    1,
    'exactly one prefers-reduced-motion rule must target the backdrop selector',
  );
  assert.match(
    guardBodies[0],
    /transition-duration\s*:\s*0\.01ms\s*!important\s*;/i,
    'the backdrop guard must clamp the transition duration',
  );
});

test('the backdrop guard is motion-only and leaves normal-motion users unchanged', () => {
  const guard = guardBodies[0] || '';
  assert.doesNotMatch(
    guard,
    /\b(?:width|height|min-width|max-width|margin|padding|top|left|right|bottom|inset|display|position|transform|opacity|background|z-index)\s*:/i,
    'the override must not set layout or visual end-state properties',
  );
  assert.match(
    baseBody || '',
    /transition\s*:\s*opacity\s+0\.25s\s+ease\s*;/i,
    'normal-motion users keep the original 0.25s opacity tween',
  );
});
