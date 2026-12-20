/**
 * Stylelint-residual CSS merge guard - scalar source-text assertions.
 *
 * Three committed rules still tripped stylelint on the `dev` tree:
 *   - artifact-editor.css declared four state-ink rules twice (bare hex base
 *     rules plus token-backed override rules);
 *   - plexiscript.css declared `.plexiscript-quick-open-row` twice (block base
 *     plus flex-line override);
 *   - plexistash.css used the deprecated `clip: rect(0, 0, 0, 0)` where every
 *     sibling visually-hidden rule uses `clip-path: inset(50%)`.
 *
 * The duplicate declarations were folded into the original rules so the final
 * computed styles and declaration order are unchanged, and every explanatory
 * comment was kept. This test reads committed blobs, not the dirty working
 * tree: set STYLELINT_CSS_REF to check a pre-fix ref and STYLELINT_CSS_DIR to
 * point at another checkout. No DOM, no deep diff -- just CSS text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const env = { ...process.env };
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];

const REF = process.env.STYLELINT_CSS_REF || 'HEAD';
const DIR = process.env.STYLELINT_CSS_DIR || process.cwd();

function read(path) {
  return execFileSync('git', ['cat-file', 'blob', `${REF}:${path}`], {
    cwd: DIR, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
}

const artifact = read('src/css/features/artifact-editor.css');
const plexiscript = read('src/css/features/plexiscript.css');
const plexistash = read('src/css/suite/plexistash.css');
const inputs = read('src/css/components/inputs.css');

const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Remove every `@media (forced-colors: active)` block (brace-balanced).
 * Forced-colors redraws are deliberate second rules for an existing selector
 * (see artifact-editor-active-line-css and
 * forced-colors-artifact-editor-active-line-css), so the duplicate-merge
 * assertions below count base rules only.
 */
function withoutForcedColors(source) {
  let out = source;
  const marker = '@media (forced-colors: active)';
  let at;
  while ((at = out.indexOf(marker)) !== -1) {
    const open = out.indexOf('{', at);
    let depth = 0;
    let close = -1;
    for (let i = open; i < out.length; i += 1) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) { close = i; break; }
      }
    }
    assert.notEqual(close, -1, 'unbalanced forced-colors media block');
    out = out.slice(0, at) + out.slice(close + 1);
  }
  return out;
}

/** All brace-balanced declaration bodies for one exact selector prelude. */
function bodiesFor(source, selector) {
  const plain = stripComments(source);
  const marker = `${selector} {`;
  const bodies = [];
  let from = 0;
  while (from < plain.length) {
    const at = plain.indexOf(marker, from);
    if (at === -1) break;
    const open = at + marker.length - 1;
    let depth = 0;
    let end = -1;
    for (let i = open; i < plain.length; i += 1) {
      if (plain[i] === '{') depth += 1;
      else if (plain[i] === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    assert.notEqual(end, -1, `unbalanced block for ${selector}`);
    bodies.push(plain.slice(open + 1, end));
    from = end + 1;
  }
  return bodies;
}

function bodyFor(source, selector) {
  const bodies = bodiesFor(source, selector);
  assert.equal(bodies.length, 1, `expected exactly one ${selector} rule, found ${bodies.length}`);
  return bodies[0];
}

test('artifact-editor state inks are declared once, with the token winning', () => {
  for (const [selector, token, fallback] of [
    ['.artifact-editor-status.dirty', '--warning', '#ffd166'],
    ['.artifact-editor-status.saved', '--success', '#29d99b'],
    ['.artifact-editor-live.active', '--accent-ink', '#36c5ff'],
    ['.artifact-editor-conflict', '--warning', '#ffd166'],
  ]) {
    const body = bodyFor(artifact, selector);
    const colors = [...body.matchAll(/(?<![-\w])color:\s*([^;]+);/g)].map((m) => m[1].trim());
    assert.deepEqual(colors, [fallback, `var(${token})`],
      `${selector} keeps its bare fallback then the token override`);
  }
  assert.match(bodyFor(artifact, '.artifact-editor-status.dirty'),
    /background:\s*rgb\(255, 184, 0, 0\.12\)/, 'amber wash unchanged');
  assert.match(bodyFor(artifact, '.artifact-editor-status.dirty'),
    /border-color:\s*rgb\(255, 184, 0, 0\.25\)/, 'amber border unchanged');
  assert.match(bodyFor(artifact, '.artifact-editor-live.active'),
    /opacity:\s*1/, 'live indicator opacity unchanged');
});

test('artifact-editor section headers and explanatory comments survive', () => {
  for (const fragment of [
    'State ink (theme-aware)',
    'markDirty()/markSaved()/markLive()',
    '--bg-tertiary chip',
    'Active-line state (theme-aware)',
    'buildExtensions()',
  ]) {
    assert.ok(artifact.includes(fragment), `comment kept: ${fragment}`);
  }
  assert.ok(bodiesFor(withoutForcedColors(artifact), '.artifact-editor-body .cm-activeLine').length === 1,
    'active-line base rule intact');
  assert.ok(bodiesFor(artifact, '.artifact-editor-status.readonly').length === 1,
    'readonly rule intact');
});

test('quick-open row is declared once and keeps its gapped flex line', () => {
  const body = bodyFor(plexiscript, '.plexiscript-quick-open-row');
  assert.match(body, /display:\s*flex\s*;/);
  assert.match(body, /align-items:\s*center\s*;/);
  assert.match(body, /gap:\s*8px\s*;/);
  assert.doesNotMatch(body, /display:\s*block\s*;/);
  for (const fragment of [
    'width: 100%', 'text-align: left', 'padding: 6px 8px',
    'border: 0', 'cursor: pointer', 'font-size: var(--text-xs)',
  ]) {
    assert.ok(body.includes(fragment), `base declaration kept: ${fragment}`);
  }
  assert.ok(plexiscript.includes('The recency-aware Quick Open palette'),
    'flex-line rationale comment kept');
  assert.ok(bodiesFor(plexiscript, '.qo-name').length === 1);
  assert.ok(bodiesFor(plexiscript, '.qo-recent-badge').length === 1);
  assert.ok(bodiesFor(plexiscript, '.plexiscript-quick-open-row.active').length === 1);
});

test('PlexiStash drop announcer uses the sibling visually-hidden pattern', () => {
  const body = bodyFor(plexistash, '.plexistash-dropzone-live');
  assert.match(body, /clip-path:\s*inset\(50%\)\s*;/);
  assert.doesNotMatch(body, /\bclip\s*:/, 'no deprecated clip property');
  for (const fragment of [
    'position: absolute', 'width: 1px', 'height: 1px', 'margin: -1px',
    'overflow: hidden', 'white-space: nowrap', 'border: 0',
  ]) {
    assert.ok(body.includes(fragment), ` visually-hidden declaration kept: ${fragment}`);
  }
  assert.ok(plexistash.includes('pointer-events:none keeps'),
    'drag-depth rationale comment kept');
  assert.match(inputs, /clip-path:\s*inset\(50%\)\s*;/,
    'sibling components use the same modern clip');
});
