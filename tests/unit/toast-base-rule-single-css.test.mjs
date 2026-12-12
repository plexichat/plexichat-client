/**
 * `.toast` base rule must be singular and cascade-equivalent.
 *
 * toast.css used to declare the base `.toast` rule twice: the main rule near
 * the top and a second one in the "Manual dismissal" section that only added
 * `position: relative` and `padding-right: 34px`. Stylelint's
 * `no-duplicate-selectors` rejects the second rule, so the two were merged
 * into the one rule.
 *
 * The merge is safe only because nothing between the old rules touched those
 * properties on `.toast` itself: the other rules in between are severity
 * variants (`.toast.<type>` / `.toast.<type>::before`) and keyframes. The one
 * ordering that matters is internal - `padding-right: 34px` must stay after
 * the `padding: 12px 20px` shorthand, otherwise the shorthand's 20px right
 * value would win and the close button would overlap the message.
 *
 * Reads the committed blob as text (not the dirty working tree); scalar and
 * string assertions only, no DOM. Set TOAST_CSS_REF to verify a pre-fix ref.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = process.cwd() + '/.git';
const WT = process.cwd();
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
  return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
    env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
}

const REF = process.env.TOAST_CSS_REF || 'HEAD';
const css = git('cat-file', 'blob', REF + ':src/css/components/toast.css');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
const comments = css.match(/\/\*[\s\S]*?\*\//g) || [];

/** Bodies of every standalone `.toast` rule (comma groups / variants ignored). */
function baseRules(source) {
  const bodies = [];
  const re = /(?:^|\n)\.toast\s*\{/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    const open = source.indexOf('{', match.index + match[0].length - 1);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          bodies.push(source.slice(open + 1, i));
          break;
        }
      }
    }
  }
  return bodies;
}

/** Normalised declarations of one rule body, in source order. */
function declarations(body) {
  return body
    .split(';')
    .map((decl) => decl.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const bodies = baseRules(plain);
const base = bodies.length === 1 ? bodies[0] : '';
const decls = declarations(base);

// Every declaration from the old base rule plus the old "Manual dismissal"
// rule, exactly once each - no declaration was dropped or duplicated.
const EXPECTED = [
  'background: var(--bg-elevated)',
  'border: 1px solid var(--border)',
  'padding: 12px 20px',
  'position: relative',
  'padding-right: 34px',
  'border-radius: var(--sq)',
  'corner-shape: var(--corner-smoothing)',
  'box-shadow: var(--shadow-menu)',
  'animation: toast-in var(--dur-slow) var(--ease-spring)',
  'max-width: min(350px, calc(100vw - 2 * var(--space-5)))',
];

test('.toast is declared exactly once so stylelint no-duplicate-selectors passes', () => {
  assert.equal(bodies.length, 1,
    `expected a single standalone .toast rule, found ${bodies.length}`);
});

test('the merged .toast rule keeps every original declaration exactly once', () => {
  assert.deepEqual([...decls].sort(), [...EXPECTED].sort(),
    'merged rule must be declaration-equivalent to the two original rules');
});

test('padding-right still follows the padding shorthand so it wins', () => {
  assert.ok(decls.indexOf('padding-right: 34px') > decls.indexOf('padding: 12px 20px'),
    'padding-right must come after padding: 12px 20px in the same rule');
});

test('the close-button geometry stays on .toast, not on a second rule', () => {
  assert.match(base, /(?:^|\s)position:\s*relative\s*;/);
  assert.match(base, /(?:^|\s)padding-right:\s*34px\s*;/);
});

test('all original explanatory comments survive the merge', () => {
  assert.ok(comments.length >= 14,
    `no comment block was lost (found ${comments.length}, expected at least 14)`);
  assert.ok(comments.some((c) => c.includes('WCAG 1.4.1')), 'colour-blind cue intent kept');
  assert.ok(comments.some((c) => c.includes('live-region announcement')),
    'the CSS-only close button keeps its live-region name intent');
  assert.ok(comments.some((c) => c.includes('aria-label')), 'aria-label intent kept');
  assert.ok(comments.some((c) => c.includes('Manual dismissal')), 'section header kept');
  assert.ok(comments.some((c) => c.includes('WCAG 2.5.8')), 'target-size intent kept');
  assert.ok(comments.some((c) => c.includes('--ring')), 'focus-ring intent kept');
  assert.ok(comments.some((c) => c.includes('toast-center.js')), 'severity-accent intent kept');
});
