/**
 * Disabled suite-ribbon button - text contrast regression (scalar source-text
 * assertions only; no DOM construction, no happy-dom, no deep object diff).
 *
 * `.suite-ribbon-btn:disabled` used `opacity: 0.4`, which composited the label
 * into the ribbon and dropped the text far below WCAG AA. The disabled state
 * now mutes with theme-aware tokens: full-alpha `--text-muted` ink on a
 * `--bg-tertiary` surface, so the dimmed look is preserved without washing
 * out the label (and the neutral background neutralises `.is-primary`'s accent).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const SHELL_CSS = fs.readFileSync(path.join(CSS_DIR, 'layout/suite-shell.css'), 'utf8');
const VARS_CSS = fs.readFileSync(path.join(CSS_DIR, 'base/variables.css'), 'utf8');

/** Declaration body of the first exact `selector { ... }` rule. */
function ruleBody(source, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`${esc}\\s*\\{([^{}]*)\\}`, 'm').exec(source);
  assert.ok(m, `expected a \`${selector} { ... }\` rule in layout/suite-shell.css`);
  return m[1];
}

const disabled = ruleBody(SHELL_CSS, '.suite-ribbon-btn:disabled');
const base = ruleBody(SHELL_CSS, '.suite-ribbon-btn');

test('disabled ribbon button no longer dims the label with opacity', () => {
  assert.doesNotMatch(
    disabled,
    /opacity\s*:/,
    'opacity on the disabled state composites text below AA; use token ink',
  );
});

test('disabled label uses full-alpha muted ink that clears AA', () => {
  assert.match(
    disabled,
    /color:\s*var\(--text-muted\)\s*;/,
    'disabled label must be full-alpha --text-muted, not composited',
  );
  assert.match(VARS_CSS, /--text-muted\s*:/, '--text-muted token must exist');
});

test('disabled surface is a neutral token, overriding the primary accent', () => {
  assert.match(
    disabled,
    /background:\s*var\(--bg-tertiary\)\s*;/,
    'disabled surface must be --bg-tertiary so .is-primary accent is neutralised',
  );
  assert.match(VARS_CSS, /--bg-tertiary\s*:/, '--bg-tertiary token must exist');
});

test('disabled affordance and base/resting styles are preserved', () => {
  assert.match(disabled, /cursor:\s*not-allowed\s*;/, 'not-allowed cursor preserved');
  assert.match(base, /color:\s*var\(--text-secondary\)\s*;/, 'resting ink unchanged');
  assert.match(SHELL_CSS, /\.suite-ribbon-btn\.is-primary\s*\{/, 'primary variant preserved');
  assert.match(SHELL_CSS, /\.suite-ribbon-btn:focus-visible/, 'focus-visible rule preserved');
});

test('disabled override introduces no bare colour literals', () => {
  assert.doesNotMatch(
    disabled,
    /#[0-9a-fA-F]{3,8}\b|\boklch\(|\brgba?\(|\bhsla?\(/i,
    'disabled state must stay theme-aware',
  );
});
