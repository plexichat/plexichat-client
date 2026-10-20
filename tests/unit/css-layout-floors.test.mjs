/**
 * CSS layout-floor guard.
 *
 * Several elements in this app carry *deliberate* `min-height` floors because
 * a child collapses to a strip without them — most visibly the PlexiSum grid
 * host, where Univer's sheet canvas shrinks to ~2px when its host is allowed
 * to reach zero height. Those floors are only as good as their cascade
 * position: a later stylesheet that re-declares a zeroing height on the SAME
 * element outranks the floor and silently re-introduces the collapse.
 *
 * That is not hypothetical. `src/css/features/suite-workspace-fixes.css` is
 * injected *after* the entry CSS, and a `min-height: 0` on
 * `.plexisum-grid-host` superseded the 320px floor declared in
 * `src/css/suite/plexisum.css`, collapsing the grid to a 27px scrolled-out
 * strip. It was caught only by the e2e renderer specs, which need a browser,
 * a Vite dev server and ~45s per run to say "the canvas is too short".
 *
 * This test reads the stylesheets directly and asks the narrower question:
 * does any rule that can win the cascade zero out a protected floor? It runs
 * in milliseconds and names the file and line.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_ROOT = fileURLToPath(new URL('../../src/css', import.meta.url));

/**
 * Elements whose height floor is load-bearing. `token` is the class that
 * carries the floor; `why` documents what breaks without it.
 *
 * Adding an entry here is cheap. Removing one should require a browser run
 * proving the collapse cannot happen.
 */
const PROTECTED_FLOORS = [
    {
        token: 'plexisum-grid-host',
        why: 'Univer sheet canvas collapses to a ~2px strip when its host reaches zero height',
    },
    {
        token: 'plexisum-univer-host',
        why: 'Univer app root absolute-fills this host; a zero height leaves the grid invisible',
    },
    {
        token: 'plexisuite-artifact-editor-host',
        why: 'embedded PlexiScribe/PlexiScript/PlexiBoard editors collapse to a ~53px host',
    },
];

/**
 * Zeroing declarations that are permitted despite matching a protected floor.
 *
 * Each entry is `<file>::<line>` from the failure message, so a legitimate
 * reset can be acknowledged (with a reason) instead of loosening the rule for
 * every element. Keep this empty wherever possible.
 */
const ALLOWED_ZEROING_RULES = new Map([
    // The launcher declares `min-height: 0` on `.plexisuite-artifact-editor-host`
    // so the host can shrink inside a flex column. `suite-workspace-fixes.css`
    // deliberately re-declares the floor with a DOUBLED class
    // (`.plexisuite-artifact-editor-host.plexisuite-artifact-editor-host`), which
    // out-specifies it — the specificity check below already accepts that pair,
    // so no exception is needed here. Kept as documentation of the intent.
]);

/** All .css files under src/css, sorted for deterministic output. */
function cssFiles(dir = CSS_ROOT) {
    const found = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) found.push(...cssFiles(full));
        else if (entry.name.endsWith('.css')) found.push(full);
    }
    return found;
}

/** Blank out comments while preserving every newline, so line numbers hold. */
function stripComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return source.length - 1;
}

/**
 * Parse a stylesheet into rules with their at-rule context.
 * Handles `@media`/`@supports` nesting; deliberately ignores `@import`
 * (the import graph is not needed to reason about specificity).
 * @returns {{selector: string, declarations: {property: string, value: string, line: number}[], atRules: string[], line: number}[]}
 */
function parseRules(css, lineOffsetFor) {
    const rules = [];
    const stack = [];
    let pending = '';
    let i = 0;
    while (i < css.length) {
        const ch = css[i];
        if (ch === ';') {
            pending = '';
            i += 1;
            continue;
        }
        if (ch === '}') {
            stack.pop();
            pending = '';
            i += 1;
            continue;
        }
        if (ch !== '{') {
            pending += ch;
            i += 1;
            continue;
        }
        const prelude = pending.trim();
        pending = '';
        if (prelude.startsWith('@')) {
            stack.push(prelude);
            i += 1;
            continue;
        }
        const end = blockEnd(css, i);
        const body = css.slice(i + 1, end);
        const declarations = [];
        for (const match of body.matchAll(/(?:^|;)\s*([-\w]+)\s*:\s*([^;]+)/g)) {
            declarations.push({
                property: match[1].toLowerCase(),
                value: match[2].trim(),
                line: lineOffsetFor(i + 1 + match.index),
            });
        }
        const ruleLine = lineOffsetFor(i - Math.max(prelude.length, 1) + 1);
        for (const selector of prelude.split(',')) {
            const trimmed = selector.trim();
            if (!trimmed) continue;
            rules.push({ selector: trimmed, declarations, atRules: [...stack], line: ruleLine });
        }
        i = end + 1;
    }
    return rules;
}

/**
 * Map a character index in `source` to its 1-based line number, resolved in
 * O(1) per lookup.
 *
 * The obvious `source.slice(0, index).split('\n').length` is O(n) per call,
 * which turned the whole scan quadratic: phosphor.css alone is ~21k lines and
 * ~4500 declarations, so every declaration re-sliced and re-split the file up
 * to its own offset. That single callback dominated this suite's runtime
 * (seconds, not milliseconds). Precomputing the line of every index once keeps
 * the same numbers without the repeated scans.
 */
function lineIndex(source) {
    const lines = new Uint32Array(source.length + 1);
    let line = 1;
    for (let i = 0; i < source.length; i += 1) {
        lines[i] = line;
        if (source[i] === '\n') line += 1;
    }
    lines[source.length] = line;
    return (index) => lines[index];
}

/** Every rule across src/css, annotated with its file. */
function allRules() {
    const out = [];
    for (const file of cssFiles()) {
        const relative = path.relative(path.join(CSS_ROOT, '..', '..'), file).split(path.sep).join('/');
        const raw = fs.readFileSync(file, 'utf8');
        const source = stripComments(raw);
        const lineOffsetFor = lineIndex(source);
        for (const rule of parseRules(source, lineOffsetFor)) out.push({ ...rule, file: relative });
    }
    return out;
}

const CLASS_TOKEN = /\.([A-Za-z_-][\w-]*)/g;

/** The rightmost compound of a selector — the part that matches the element itself. */
function rightmostCompound(selector) {
    const parts = selector.replace(/::?[\w-]+(\([^)]*\))?/g, (m) => m).split(/\s*[>+~]\s*|\s+/).filter(Boolean);
    return parts[parts.length - 1] || '';
}

/** Class tokens present in the rightmost compound of `selector`. */
function rightCompoundClasses(selector) {
    const tokens = [];
    for (const match of rightmostCompound(selector).matchAll(CLASS_TOKEN)) tokens.push(match[1]);
    return tokens;
}

/** CSS specificity as [ids, classes/attrs/pseudo-classes, types/pseudo-elements]. */
function specificity(selector) {
    const ids = (selector.match(/#[\w-]+/g) || []).length;
    const classes = (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(\([^)]*\))?/g) || []).length;
    const types = (selector.match(/(^|[\s>+~])([a-z][\w-]*)/g) || []).length
        + (selector.match(/::[\w-]+/g) || []).length;
    return [ids, classes, types];
}

function compareSpecificity(a, b) {
    for (let i = 0; i < 3; i += 1) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
}

const isZero = (value) => /^0(\.0+)?(px|%|em|rem|vh|vw)?$/i.test(value.replace(/\s+/g, ''));

const ZEROING_PROPERTIES = new Set(['min-height', 'height', 'max-height']);
const FLOOR_PROPERTY = 'min-height';

const rules = allRules();

test('parses the stylesheet tree (guards against a silently empty scan)', () => {
    assert.ok(rules.length > 1000, `expected a large rule set, parsed ${rules.length}`);
    const withMinHeight = rules.filter((rule) =>
        rule.declarations.some((declaration) => declaration.property === FLOOR_PROPERTY));
    assert.ok(withMinHeight.length > 50, `expected many min-height rules, found ${withMinHeight.length}`);
});

for (const { token, why } of PROTECTED_FLOORS) {
    test(`the ${token} height floor is still declared`, () => {
        const floors = rules.flatMap((rule) =>
            rightCompoundClasses(rule.selector).includes(token)
                ? rule.declarations
                    .filter((declaration) => declaration.property === FLOOR_PROPERTY && !isZero(declaration.value))
                    .map((declaration) => ({ ...declaration, file: rule.file, selector: rule.selector }))
                : []);
        assert.ok(
            floors.length > 0,
            `no positive ${FLOOR_PROPERTY} floor is declared for .${token}.\n` +
            `The floor exists because: ${why}.\n` +
            'If the element was renamed, update PROTECTED_FLOORS in this test.',
        );
    });

    test(`no rule that out-specifies the ${token} floor zeroes it out`, () => {
        const floors = [];
        const zeroing = [];
        for (const rule of rules) {
            if (!rightCompoundClasses(rule.selector).includes(token)) continue;
            for (const declaration of rule.declarations) {
                if (declaration.property === FLOOR_PROPERTY && !isZero(declaration.value)) {
                    floors.push({ ...declaration, file: rule.file, selector: rule.selector });
                } else if (ZEROING_PROPERTIES.has(declaration.property) && isZero(declaration.value)) {
                    zeroing.push({ ...declaration, file: rule.file, selector: rule.selector });
                }
            }
        }

        const offenders = [];
        for (const zero of zeroing) {
            const key = `${zero.file}::${zero.line}`;
            if (ALLOWED_ZEROING_RULES.has(key)) continue;
            const zeroSpec = specificity(zero.selector);
            // A reset only clobbers when it can win the cascade outright.
            const beatenFloors = floors.filter((floor) => compareSpecificity(zeroSpec, specificity(floor.selector)) >= 0);
            if (beatenFloors.length > 0) offenders.push({ zero, zeroSpec, beatenFloors });
        }

        assert.deepEqual(
            offenders.map((offender) => ({
                zero: `${offender.zero.file}:${offender.zero.line} ${offender.zero.property}: ${offender.zero.value} (${offender.zero.selector}) spec=${offender.zeroSpec.join(',')}`,
                beats: offender.beatenFloors.map((floor) => `${floor.file}:${floor.line} ${floor.property}: ${floor.value} (${floor.selector})`),
            })),
            [],
            `.${token} carries a deliberate height floor because: ${why}.\n` +
            'A zeroing rule that out-specifies it wins the cascade and re-introduces the collapse.\n' +
            'Drop the zeroing declaration, or raise the floor rule\'s specificity deliberately.',
        );
    });
}

test('each protected floor can actually be reasoned about (sanity check on the parser)', () => {
    // Proves the specificity/compound parsing used above flags a known-bad
    // shape: a shell-qualified reset on an element floored by a bare class.
    const resetSpecificity = specificity('.plexisuite-shell.plexisuite-workspace-mode .some-host');
    const floorSpecificity = specificity('.some-host');
    assert.ok(compareSpecificity(resetSpecificity, floorSpecificity) > 0);
    assert.deepEqual(rightCompoundClasses('.plexisuite-shell.plexisuite-workspace-mode .some-host'), ['some-host']);
});
