/**
 * Selector budget for the whole stylesheet tree.
 *
 * This is a fast, browser-free guard against the selector shapes that make
 * style recalculation expensive: deep descendant chains, document-wide
 * universal selectors outside the reset, unbounded :has() arguments, and
 * runaway specificity. It reads the CSS directly, so a regression is named by
 * file and selector instead of surfacing later as a vague first-paint slowdown.
 *
 * The budget is intentionally a ceiling, not a style guide: it fails on new
 * expensive patterns while leaving the existing reviewed selectors alone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_ROOT = fileURLToPath(new URL('../../src/css/', import.meta.url));

const LIMITS = {
    maxCompounds: 4,
    maxHasSelectors: 10,
    maxHasArgumentLength: 80,
    maxIds: 2,
    maxClassLike: 5,
};

/**
 * Four direct-child `> *` nowrap rules shipped with the WCAG 1.4.10 reflow
 * fixes for small action bars built in JS (see the matching `*-reflow-css`
 * tests). They are reviewed exceptions, grandfathered by exact file+selector
 * key: the key must match wholesale, so a universal selector in any other
 * file — or a new one in these files — is still reported as a violation.
 */
const REVIEWED_UNIVERSAL_SELECTORS = new Set([
    'features/suite-workspace-fixes.css: .plexisuite-workspace-heading .plexisuite-workspace-actions > *',
    'features/voice.css: .voice-recorder-actions > *',
    'suite/plexistash.css: .plexistash-selectionbar .plexistash-selection-actions > *',
    'suite/plexistash.css: .plexistash-viewer-head .plexistash-viewer-actions > *',
    // Reduced-motion resets: both sit inside @media (prefers-reduced-motion:
    // reduce) and exist to cancel every animation/transition in a subtree, so
    // the descendant universal is the point. The quadratic scan this file used
    // to run never reached them; they are reviewed here rather than rewritten,
    // and the exact file+selector key still rejects the same shape anywhere
    // else, including a new one in these two files.
    'components/state-machine-view.css: .pcx-state-view *',
    'layout/suite-shell.css: .suite-frame *',
    'layout/suite-shell.css: .suite-frame *::before',
    'layout/suite-shell.css: .suite-frame *::after',
]);

/** Blank out comments while keeping offsets and newlines stable. */
function stripComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

/** Split on a separator only at parenthesis depth zero. */
function splitTopLevel(source, separator) {
    const parts = [];
    let depth = 0;
    let current = '';
    for (const ch of source) {
        if (ch === '(') depth += 1;
        else if (ch === ')') depth -= 1;
        if (ch === separator && depth === 0) {
            parts.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}

/**
 * Selector preludes of every style rule, ignoring @-rule bodies.
 *
 * One linear pass over the stripped stylesheet instead of a regex: the old
 * `(^|[};])\s*([^{};]+)\s*\{` scan backtracks quadratically over the 1.3 MB
 * tree and spent ~5.9s of an audit that is meant to be a cheap guard (the
 * performance gate reds any unit test over 5s). Text before a `{` is the
 * rule's prelude; `}` and `;` end the previous rule, and `{` ends an at-rule
 * prelude, so each scan starts after the last of those.
 */
function selectors(css) {
    const plain = stripComments(css);
    const out = [];
    let start = 0;
    for (let i = 0; i < plain.length; i += 1) {
        const ch = plain[i];
        if (ch === '}') { start = i + 1; continue; }
        if (ch !== '{' && ch !== ';') continue;
        if (ch === '{') {
            const prelude = plain.slice(start, i).trim();
            if (prelude && !prelude.startsWith('@')) {
                for (const selector of splitTopLevel(prelude, ',')) {
                    if (selector && !selector.startsWith('@')) out.push(selector.replace(/\s+/g, ' ').trim());
                }
            }
        }
        start = i + 1;
    }
    return out;
}

/** Combinator-separated compounds of a selector (parentheses are opaque). */
function compounds(selector) {
    const parts = [];
    let depth = 0;
    let current = '';
    for (const ch of selector) {
        if (ch === '(') depth += 1;
        else if (ch === ')') depth -= 1;
        if (depth === 0 && (/\s/.test(ch) || ch === '>' || ch === '+' || ch === '~')) {
            if (current.trim()) parts.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}

const hasArguments = (selector) => [...selector.matchAll(/:has\(([^)]*)\)/g)].map((match) => match[1]);
const idCount = (selector) => (selector.match(/#[\w-]+/g) || []).length;
const classLikeCount = (selector) => (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(\([^)]*\))?/g) || []).length;
const hasUniversal = (selector) => /(^|[\s>+~])\*(::?[\w-]+)?($|[\s>+~:.])/.test(selector);

/** Return the budget violations in one stylesheet. */
function audit(css, file) {
    const violations = [];
    let hasCount = 0;
    for (const selector of selectors(css)) {
        const count = compounds(selector).length;
        if (count > LIMITS.maxCompounds) {
            violations.push(`${file}: ${selector} — ${count} compounds (max ${LIMITS.maxCompounds})`);
        }
        if (hasUniversal(selector) && file !== 'base/reset.css') {
            const key = `${file}: ${selector}`;
            if (!REVIEWED_UNIVERSAL_SELECTORS.has(key)) {
                violations.push(`${key} — universal selector outside the reset`);
            }
        }
        if (idCount(selector) > LIMITS.maxIds) {
            violations.push(`${file}: ${selector} — ${idCount(selector)} ids (max ${LIMITS.maxIds})`);
        }
        if (classLikeCount(selector) > LIMITS.maxClassLike) {
            violations.push(`${file}: ${selector} — ${classLikeCount(selector)} class-like tokens (max ${LIMITS.maxClassLike})`);
        }
        for (const argument of hasArguments(selector)) {
            hasCount += 1;
            const tooWide = splitTopLevel(argument, ',').some(
                (part) => compounds(part).length > 2 || part.includes('*') || part.includes('>'),
            );
            if (argument.length > LIMITS.maxHasArgumentLength || tooWide) {
                violations.push(`${file}: ${selector} — unbounded :has() argument`);
            }
        }
    }
    if (hasCount > LIMITS.maxHasSelectors) {
        violations.push(`${file}: ${hasCount} :has() selectors (max ${LIMITS.maxHasSelectors})`);
    }
    return violations;
}

function cssFiles(dir = CSS_ROOT, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) cssFiles(full, out);
        else if (entry.name.endsWith('.css')) out.push(full);
    }
    return out;
}

const sheets = cssFiles();

test('the audit actually sees the stylesheet tree', () => {
    assert.ok(sheets.length >= 40, `expected the full tree, found ${sheets.length} files`);
    const total = sheets.reduce((sum, file) => sum + selectors(fs.readFileSync(file, 'utf8')).length, 0);
    assert.ok(total > 5000, `expected thousands of selectors, found ${total}`);
});

test('every stylesheet stays inside the selector budget', () => {
    const violations = sheets.flatMap((file) =>
        audit(fs.readFileSync(file, 'utf8'), path.relative(CSS_ROOT, file).split(path.sep).join('/')));
    assert.deepEqual(violations, [], 'new expensive selectors must be refactored, not budgeted away');
});

test('the budget rejects synthetic expensive selectors (self-test)', () => {
    assert.deepEqual(
        audit('.a { color: red }', 'synthetic.css'),
        [],
    );
    assert.match(
        audit('.a .b .c .d .e { color: red }', 'synthetic.css')[0],
        /5 compounds \(max 4\)/,
    );
    assert.match(
        audit('body *:hover { color: red }', 'synthetic.css')[0],
        /universal selector outside the reset/,
    );
    assert.match(
        audit('.voice-recorder-actions > * { color: red }', 'synthetic.css')[0],
        /universal selector outside the reset/,
        'a reviewed selector is still rejected outside its exact file',
    );
    assert.match(
        audit('.a:has(.b .c .d .e .f .g) { color: red }', 'synthetic.css')[0],
        /unbounded :has\(\) argument/,
    );
    assert.deepEqual(
        audit('* { box-sizing: border-box }', 'base/reset.css'),
        [],
        'the reset is the one place a universal selector is expected',
    );
});
