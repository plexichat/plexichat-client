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
 * Every rule whose selector list contains `selector`, in source order, with
 * the at-rule context it lives in (`''` at the top level).
 *
 * The previous helper searched for the literal `${selector} {`. That misses a
 * selector written in a comma group - `.plexiscript-quick-open-row.active` is
 * deliberately redrawn in a grouped forced-colors rule - and it can match a
 * longer descendant selector that merely ends with the same compound. Either
 * miss lets a second rule hide from the merge guard. Splitting the prelude on
 * commas and recording the enclosing at-rules keeps the count honest and lets
 * the guard classify an occurrence instead of stripping media blocks.
 */
function rulesFor(source, selector) {
  const plain = stripComments(source);
  const rules = [];
  const atRules = [];
  let start = 0;
  for (let i = 0; i < plain.length; i += 1) {
    const ch = plain[i];
    if (ch === '}') { atRules.pop(); start = i + 1; continue; }
    if (ch !== '{') {
      if (ch === ';') start = i + 1;
      continue;
    }
    const prelude = plain.slice(start, i).trim().replace(/\s+/g, ' ');
    start = i + 1;
    if (prelude.startsWith('@')) { atRules.push(prelude); continue; }
    const selectors = prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    let depth = 1;
    let end = -1;
    for (let j = i + 1; j < plain.length; j += 1) {
      if (plain[j] === '{') depth += 1;
      else if (plain[j] === '}') {
        depth -= 1;
        if (depth === 0) { end = j; break; }
      }
    }
    assert.notEqual(end, -1, `unbalanced block for ${prelude}`);
    if (selectors.includes(selector)) {
      rules.push({ context: atRules.join(' >> '), body: plain.slice(i + 1, end) });
    }
    i = end;
    start = end + 1;
  }
  return rules;
}

const inForcedColors = (rule) => rule.context.includes('@media (forced-colors: active)');

/**
 * The one top-level rule for `selector`. Any further occurrence must be a
 * deliberate forced-colors redraw (see artifact-editor-active-line-css and
 * forced-colors-artifact-editor-active-line-css); a duplicate hidden in some
 * other at-rule is still reported.
 */
function bodyFor(source, selector) {
  const rules = rulesFor(source, selector);
  const base = rules.filter((rule) => rule.context === '');
  assert.equal(base.length, 1,
    `expected exactly one top-level ${selector} rule, found ${base.length}`);
  for (const rule of rules.filter((r) => r.context !== '')) {
    assert.ok(inForcedColors(rule),
      `${selector} is re-declared outside forced-colors: ${rule.context}`);
  }
  return base[0].body;
}

test('the merge guard attributes grouped, nested and media-scoped rules (self-test)', () => {
  const synthetic = [
    '.a { color: red; }',
    '.a { color: blue; }',
    '.x .a { color: black; }',
    '@media (width <= 480px) { .a { color: green; } }',
    '@media (forced-colors: active) { .a, .b { outline: 1px solid CanvasText; } }',
    '@supports (display: grid) { .a { color: teal; } .a { color: olive; } }',
    '@container card (width > 300px) { .a { color: navy; } .a { color: maroon; } }',
    '@media (width <= 480px) { @media (prefers-reduced-motion: reduce) { .a { color: purple; } .a { color: orange; } } }',
    '@media (width <= 480px) { @supports (display: grid) { .a { color: lime; } .a { color: pink; } } }',
  ].join('\n');
  const rules = rulesFor(synthetic, '.a');
  const countIn = (context) => rules.filter((rule) => rule.context === context).length;
  assert.equal(countIn(''), 2,
    'both top-level duplicates are counted despite the later at-rules');
  assert.equal(countIn('@media (width <= 480px)'), 1,
    'a width media re-declaration is not merged into the base count');
  assert.equal(rules.filter(inForcedColors).length, 1,
    'a grouped forced-colors redraw is attributed to forced-colors');
  assert.equal(countIn('@supports (display: grid)'), 2,
    'a duplicate inside @supports is attributed to @supports');
  assert.equal(countIn('@container card (width > 300px)'), 2,
    'a duplicate inside @container is attributed to @container');
  assert.equal(countIn('@media (width <= 480px) >> @media (prefers-reduced-motion: reduce)'), 2,
    'a duplicate inside nested @media keeps both contexts');
  assert.equal(countIn('@media (width <= 480px) >> @supports (display: grid)'), 2,
    'a duplicate inside @supports nested in @media keeps both contexts');
  assert.equal(rules.length, 12,
    'the descendant .x .a rule is not mistaken for .a');

  // The merge guard must report a duplicate in each new context instead of
  // merging it into the single top-level rule.
  for (const [label, duplicate] of [
    ['@supports', '@supports (display: grid) { .a { color: red; } .a { color: blue; } }'],
    ['@container', '@container card (width > 300px) { .a { color: red; } .a { color: blue; } }'],
    ['nested @media', '@media (width <= 480px) { @media (prefers-reduced-motion: reduce) { .a { color: red; } .a { color: blue; } } }'],
  ]) {
    assert.throws(() => bodyFor(`.a { color: black; }\n${duplicate}`, '.a'),
      /is re-declared outside forced-colors/,
      `${label} duplicate is reported by the merge guard`);
  }
});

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
  const activeLine = rulesFor(artifact, '.artifact-editor-body .cm-activeLine');
  assert.equal(activeLine.filter((rule) => rule.context === '').length, 1,
    'active-line base rule intact');
  assert.equal(activeLine.filter(inForcedColors).length, 1,
    'the forced-colors redraw still covers the active line');
  assert.equal(activeLine.length, 2, 'no unclassified re-declaration of the active line');
  assert.equal(rulesFor(artifact, '.artifact-editor-status.readonly').filter((rule) => rule.context === '').length, 1,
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
  bodyFor(plexiscript, '.qo-name');
  bodyFor(plexiscript, '.qo-recent-badge');
  const activeRow = rulesFor(plexiscript, '.plexiscript-quick-open-row.active');
  assert.equal(activeRow.filter((rule) => rule.context === '').length, 1,
    'one base active-row rule');
  assert.equal(activeRow.filter(inForcedColors).length, 1,
    'the grouped forced-colors redraw is attributed to forced-colors, not merged away');
  assert.equal(activeRow.length, 2, 'no unclassified re-declaration of the active row');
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
