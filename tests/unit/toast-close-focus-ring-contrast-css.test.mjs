/**
 * Toast close-button keyboard focus ring must use the theme-aware --ring token.
 *
 * `.pcx-toast-close` is a real <button> (toast-dismiss.js). Its :focus-visible
 * rule used `outline: 2px solid var(--accent)` -- the raw mint *fill* token,
 * which stays pale in the light theme while the toast surface
 * (`--bg-elevated`) is opaque near-white. Measured from the live tokens that
 * pairing is ~1.86:1, below WCAG 1.4.11's 3:1 floor for a non-text focus
 * indicator. --ring deepens to --accent-ink in the light theme and aliases
 * --accent in dark themes, so switching only this declaration keeps the dark
 * appearance and fixes the light one.
 *
 * Reads committed blobs as text (not the dirty working tree); scalar string
 * and numeric contrast assertions only, no DOM. Set UI241_CSS_REF to a
 * pre-fix ref to prove the assertions fail before the fix.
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

const REF = process.env.UI241_CSS_REF || 'HEAD';
const committed = (rel) => git('cat-file', 'blob', REF + ':' + rel);
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const TOAST = strip(committed('src/css/components/toast.css'));
const VARIABLES = committed('src/css/base/variables.css');
const DISMISS = committed('src/js/ui/toast-dismiss.js');

/** Body of the balanced declaration block opened by the matched selector. */
function ruleBody(source, selectorRx) {
  const m = selectorRx.exec(source);
  assert.ok(m, `missing rule: ${selectorRx}`);
  const open = source.indexOf('{', m.index + m[0].length - 1);
  assert.notEqual(open, -1, 'missing declaration block');
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail('unbalanced declaration block');
}

function themeSection(theme) {
  if (theme === null) return VARIABLES;
  const start = VARIABLES.indexOf(`[data-theme="${theme}"]`);
  assert.notEqual(start, -1, `missing theme block: ${theme}`);
  const rest = VARIABLES.slice(start);
  const next = rest.indexOf('\n[data-theme=', 2);
  return next > 0 ? rest.slice(0, next) : rest;
}

/** Resolve a token in a theme, following var() aliases, falling back to :root. */
function resolveToken(theme, name) {
  const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
  const read = (n) => {
    for (const section of sections) {
      const m = section.match(new RegExp(`(?:^|\\n)\\s*${n}:\\s*([^;]+);`));
      if (m) return m[1].trim();
    }
    return null;
  };
  let value = read(name);
  for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
    const inner = value.match(/var\(([^,)]+)/);
    assert.ok(inner, `cannot follow alias: ${value}`);
    value = read(inner[1]);
  }
  assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
  return value;
}

function parseOklch(value) {
  const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
  assert.ok(m, `unsupported OKLCH value: ${value}`);
  return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** --ring is a plain OKLCH alias, or the light-theme color-mix deepening. */
function ringInk(theme) {
  const raw = resolveToken(theme, '--ring');
  if (!raw.startsWith('color-mix')) return parseOklch(raw);
  const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
  assert.ok(m, `unexpected --ring mix: ${raw}`);
  const keep = 1 - Number(m[1]) / 100;
  const accent = parseOklch(resolveToken(theme, '--accent'));
  return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

function oklchToLinearRgb({ L, C, h }) {
  const hr = (h * Math.PI) / 180;
  const a = C * Math.cos(hr), b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrast(ink, surface) {
  const a = luminance(oklchToLinearRgb(ink));
  const b = luminance(oklchToLinearRgb(surface));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const FOCUS_RX = /(?:^|\n)\s*\.pcx-toast-close:focus-visible\s*\{/;
const TOAST_RX = /(?:^|\n)\s*\.toast\s*\{/;
const focusBlock = ruleBody(TOAST, FOCUS_RX);
const lightSurface = parseOklch(resolveToken('light', '--bg-elevated'));

test('toast dismiss control is a focusable button with an accessible name', () => {
  assert.match(DISMISS, /doc\.createElement\('button'\)/);
  assert.match(DISMISS, /button\.className\s*=\s*'pcx-toast-close'/);
  assert.match(DISMISS, /button\.setAttribute\('aria-label',\s*'Dismiss notification'\)/);
});

test('the toast is an opaque near-white surface in the light theme', () => {
  assert.match(ruleBody(TOAST, TOAST_RX), /background:\s*var\(--bg-elevated\)\s*;/);
  assert.ok(/oklch\(100%/.test(resolveToken('light', '--bg-elevated')));
});

test('raw --accent fill failed the 3:1 non-text floor on the light toast', () => {
  const before = contrast(parseOklch(resolveToken('light', '--accent')), lightSurface);
  assert.ok(before < 3, `light focus ring in raw --accent was ${before.toFixed(2)}:1 (expected < 3)`);
});

test('the close focus ring uses the theme-aware --ring token at 2px', () => {
  assert.match(focusBlock, /outline:\s*2px solid var\(--ring\)\s*;/);
  assert.doesNotMatch(focusBlock, /outline:[^;]*var\(--accent[,)]/);
  assert.match(focusBlock, /outline-offset:\s*1px\s*;/);
});

test('theming keeps 3:1 in light and preserves the dark accent appearance', () => {
  const after = contrast(ringInk('light'), lightSurface);
  assert.ok(after >= 3, `light --ring focus ring was ${after.toFixed(2)}:1 (expected >= 3)`);
  assert.deepEqual(ringInk('dark'), parseOklch(resolveToken('dark', '--accent')));
});
