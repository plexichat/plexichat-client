/**
 * WCAG 1.4.10 reflow guard for the shared PlexiSuite workspace header row.
 *
 * `.plexisuite-workspace-heading` is a `display:flex` row with a fixed
 * `gap: var(--space-md)` and no wrapping in launcher.css.
 * renderWorkspaceHeader() mounts several icon+label segments in it: the Back
 * button, the app chip, the title/subtitle copy, the status badge and the
 * Rename/Delete/Export action bar (each an icon plus a text label). Inside a
 * narrow suite pane (the embedded artifact host can be ~195px wide, and the
 * workspace lane narrows further at 320px / 200% zoom) the action bar could
 * not stack beneath the title, so its buttons lost alignment with the badge
 * and were pushed out of view. The fix lets the row wrap onto token-spaced
 * lines (`flex-wrap: wrap`, `column-gap: var(--space-md)` = old 16px,
 * `row-gap: var(--space-xs)`) while each labelled segment stays one line.
 * Geometry only: colours, type, padding and the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const FIXES = fs.readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url),
    'utf8',
);
const LAUNCHER = fs.readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/suite/shared/workspace-header.js', import.meta.url),
    'utf8',
);
const ART = fs.readFileSync(
    new URL('../../src/js/suite/shared/artifact-workspace.js', import.meta.url),
    'utf8',
);

function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

function blockContaining(css, needle) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        if (match[1].includes(needle)) return match[2];
    }
    assert.fail(`missing CSS rule containing: ${needle}`);
}

test('source header rule keeps its single-line flex-row chrome', () => {
    const row = blockFor(LAUNCHER, '.plexisuite-workspace-heading');
    assert.match(row, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(row, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(row, /gap:\s*var\(--space-md\)\s*;/, 'column gap stays token-backed');
    assert.doesNotMatch(row, /flex-wrap/, 'owner stylesheet is left untouched');
    assert.match(row, /padding-bottom:\s*var\(--space-md\)\s*;/, 'padding unchanged');
    assert.match(row, /border-bottom:\s*1px solid var\(--border\)\s*;/, 'border unchanged');
});

test('header reflows segments onto token-spaced rows instead of clipping them', () => {
    const fix = blockFor(FIXES, '.plexisuite-workspace-heading.plexisuite-workspace-heading');
    assert.match(fix, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(fix, /flex-wrap:\s*nowrap\b/);
    assert.match(fix, /gap:\s*var\(--space-xs\)\s+var\(--space-md\)\s*;/, 'row and column gaps stay token-backed');
    assert.doesNotMatch(fix, /gap:\s*var\(--space-xs\)\s*;/, 'column gap is explicitly set');
    assert.doesNotMatch(fix, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('each labelled header segment stays a single line when wrapped', () => {
    const seg = blockContaining(FIXES, '.plexisuite-workspace-actions > *');
    assert.match(seg, /white-space:\s*nowrap\b/, 'action buttons stay atomic');
    const chip = blockContaining(FIXES, '.plexisuite-workspace-app-chip');
    assert.match(chip, /white-space:\s*nowrap\b/, 'app chip stays atomic');
    const badge = blockContaining(FIXES, '.plexisuite-status-badge');
    assert.match(badge, /white-space:\s*nowrap\b/, 'status badge stays atomic');
});

test('spacing tokens resolve to the old column gap and the new row gap', () => {
    assert.match(TOKENS, /--space-md:\s*var\(--space-4\)\s*;/, '--space-md aliases --space-4');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
    assert.match(TOKENS, /--space-4:\s*16px\s*;/, '--space-4 must remain 16px');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
});

test('live markup mounts the multi-segment header and loads the fix', () => {
    assert.ok(JS.includes("el('div', 'plexisuite-workspace-heading')"), 'missing header row');
    assert.ok(JS.includes('plexisuite-workspace-title-line'), 'missing title line');
    assert.ok(JS.includes('plexisuite-workspace-app-chip'), 'missing icon+label app chip');
    assert.ok(JS.includes('plexisuite-status-badge'), 'missing status badge');
    assert.ok(JS.includes('plexisuite-workspace-actions'), 'missing action bar');
    assert.match(JS, /for \(const action of actions\)/, 'action buttons are mounted per entry');
    assert.match(JS, /action\.icon/, 'action buttons carry icons');
    assert.match(JS, /action\.label/, 'action buttons carry labels');
    assert.match(JS, /renderExportDropdown\(exports, onExport\)/, 'export control mounted');
    assert.ok(JS.includes("back.append(icon('arrow-left'))"), 'back button carries an icon');
    assert.ok(ART.includes('css/features/suite-workspace-fixes.css'), 'fix stylesheet is loaded on suite workspaces');
});

test('fix is geometry-only: no colour or type token changed', () => {
    const fix = blockFor(FIXES, '.plexisuite-workspace-heading.plexisuite-workspace-heading');
    assert.doesNotMatch(fix, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.doesNotMatch(fix, /font-|color:|background:/, 'no type or colour property touched');
});
