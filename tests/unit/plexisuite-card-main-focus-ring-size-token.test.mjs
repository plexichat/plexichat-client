/**
 * Regression: the PlexiSuite card main keyboard focus boundary must reuse the
 * documented --suite-focus-ring-size token (2px) rather than a hard-coded
 * literal border/outline width. Preserves the exact rendered appearance:
 * same 2px width, solid accent ink, -2px offset and squircle radius.
 *
 * Reads the committed stylesheets as text only — scalar/string assertions,
 * no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const launcherCss = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);
const shellCss = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function ruleBody(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced rule: ${selector}`);
    return plain.slice(open + 1, close);
}

const SELECTOR = '.plexisuite-card-main:focus-visible';

test('the suite focus-ring-size token exists and computes to 2px', () => {
    assert.match(
        shellCss,
        /--suite-focus-ring-size:\s*2px\s*;/,
        '--suite-focus-ring-size must remain the existing 2px focus width token',
    );
});

test('card main keyboard focus uses the token, not a hard-coded 2px boundary', () => {
    const body = ruleBody(launcherCss, SELECTOR);
    assert.match(
        body,
        /outline:\s*var\(--suite-focus-ring-size\)\s+solid\s+var\(--accent\)\s*;/,
        'the 2px focus outline must resolve through --suite-focus-ring-size',
    );
    assert.equal(
        /outline:\s*2px\b/.test(body),
        false,
        'the hard-coded 2px outline width must be gone',
    );
});

test('card main focus appearance is unchanged apart from the token', () => {
    const body = ruleBody(launcherCss, SELECTOR);
    assert.match(body, /solid\s+var\(--accent\)/, 'accent ink is unchanged');
    assert.match(body, /outline-offset:\s*-2px\s*;/, 'inset offset is unchanged');
    assert.match(body, /border-radius:\s*var\(--radius-lg\)\s*;/, 'radius is unchanged');
});
