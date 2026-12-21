/**
 * Global z-index scale census.
 *
 * src/css/base/variables.css documents the stacking ladder that every
 * body-mounted surface is supposed to use. Several floating surfaces had
 * escaped it with ad-hoc 9999-100001 values, so paint order depended on
 * whichever literal was typed last instead of on the documented tiers --
 * and the server-shutdown notice could be painted under an open suite
 * editor's chrome.
 *
 * This guard walks every CSS file and every JS inline style under src/ and
 * fails on any numeric z-index above the ladder's top tier. Component-local
 * values (badges, sticky table cells, minimap controls) are deliberately
 * allowed: they stay inside their own stacking context, never compete with
 * the global ladder, and would be wrong to promote to a global token.
 *
 * ALLOWLIST is intentionally empty: no surface currently needs an exception.
 * Add an entry only for a genuinely exceptional case, with a reason.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = fileURLToPath(new URL('../../src/', import.meta.url));
const VARIABLES = readFileSync(join(SRC_ROOT, 'css/base/variables.css'), 'utf8');

/** path (relative to src/) -> Set of raw values allowed above the top tier */
const ALLOWLIST = new Map();

function tokenMap() {
    const tokens = new Map();
    const re = /--(z-[a-z0-9-]+)\s*:\s*(\d+)\s*;/g;
    let match;
    while ((match = re.exec(VARIABLES))) tokens.set(match[1], Number(match[2]));
    return tokens;
}

function tokenValue(name) {
    const tokens = tokenMap();
    assert.ok(tokens.has(name), `missing --${name} in the shared z-index scale`);
    return tokens.get(name);
}

function walk(dir) {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else files.push(full);
    }
    return files;
}

/** Every numeric z-index in a source file, CSS or JS inline style. */
function rawZIndexes(source, isCss) {
    const text = isCss ? source.replace(/\/\*[\s\S]*?\*\//g, '') : source;
    const values = [];
    for (const re of [/z-index\s*:\s*(-?\d+)/g, /zIndex\s*[:=]\s*(-?\d+)/g]) {
        let match;
        while ((match = re.exec(text))) values.push(Number(match[1]));
    }
    return values;
}

/** Declaration body of an exact selector (brace-balanced). */
function ruleBody(css, selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS rule: ${selector}`);
}

test('the documented z-index ladder is strictly ascending', () => {
    const tokens = tokenMap();
    const ladder = [
        'z-dropdown', 'z-sticky', 'z-sidebar', 'z-nav', 'z-overlay',
        'z-modal-backdrop', 'z-modal', 'z-context-menu', 'z-tooltip',
        'z-toast', 'z-banner', 'z-suite-popover', 'z-suite-panel',
        'z-suite-menu', 'z-critical',
    ];
    for (const name of ladder) assert.ok(tokens.has(name), `missing --${name}`);
    for (let i = 1; i < ladder.length; i += 1) {
        assert.ok(
            tokens.get(ladder[i]) > tokens.get(ladder[i - 1]),
            `--${ladder[i]} (${tokens.get(ladder[i])}) must sit above ` +
            `--${ladder[i - 1]} (${tokens.get(ladder[i - 1])})`,
        );
    }
    assert.equal(new Set(tokens.values()).size, tokens.size,
        'every tier needs a distinct value');
});

test('no raw z-index escapes the documented scale', () => {
    const top = Math.max(...tokenMap().values());
    const offenders = [];
    for (const file of walk(SRC_ROOT)) {
        if (!['.css', '.js', '.html'].includes(extname(file))) continue;
        const rel = file.slice(SRC_ROOT.length);
        const allowed = ALLOWLIST.get(rel);
        for (const value of rawZIndexes(readFileSync(file, 'utf8'), extname(file) === '.css')) {
            if (value > top && !(allowed && allowed.has(value))) {
                offenders.push(`${rel}: z-index ${value}`);
            }
        }
    }
    assert.deepEqual(
        offenders,
        [],
        `raw z-index above --z-critical (${top}); use a documented tier or ` +
        'add a justified allowlist entry',
    );
});

test('the former ad-hoc surfaces use the shared tokens', () => {
    const css = (rel) => readFileSync(join(SRC_ROOT, rel), 'utf8');
    const cases = [
        ['css/components/modals-deferred.css', '#server-shutdown-modal', 'z-critical'],
        ['css/components/modals-deferred.css', '.pdf-preview-modal', 'z-modal'],
        ['css/features/messages.css', '.special-create-popup', 'z-context-menu'],
        ['css/features/profile.css', '.tier-limits-tooltip', 'z-tooltip'],
        ['css/join.css', '.Join-request-notification', 'z-toast'],
        ['css/features/whiteboard.css', '.whiteboard-note-popup', 'z-suite-popover'],
        ['css/features/whiteboard.css', '.whiteboard-templates', 'z-suite-menu'],
        ['css/features/plexiscribe.css', '.plexiscribe-popover', 'z-suite-popover'],
        ['css/features/plexiscribe.css', '.plexiscribe-history-panel', 'z-suite-panel'],
        ['css/features/plexiscribe.css', '.plexiscribe-table-menu', 'z-suite-menu'],
        ['css/features/plexiscript.css', '.plexiscript-completions', 'z-suite-panel'],
        ['css/features/plexiscript.css', '.plexiscript-hover-docs', 'z-suite-menu'],
        ['css/features/plexiscript.css', '.plexiscript-overlay', 'z-suite-menu'],
    ];
    for (const [rel, selector, token] of cases) {
        const body = ruleBody(css(rel), selector);
        assert.match(
            body,
            new RegExp(`z-index:\\s*var\\(--${token}\\)\\s*;`),
            `${selector} in ${rel} must stack on --${token}`,
        );
        assert.doesNotMatch(body, /z-index:\s*\d+\s*;/,
            `${selector} must not carry a magic-number z-index`);
    }

    // Body-mounted fallback shells are ordinary modals, not an extra tier.
    for (const rel of ['js/whiteboard/lifecycle.js', 'js/plexiscript/lifecycle.js']) {
        assert.match(readFileSync(join(SRC_ROOT, rel), 'utf8'),
            /z-index:var\(--z-modal,1000\)/,
            `${rel} fallback shell must use the modal tier`);
    }
});

test('the shutdown notice outranks every suite surface', () => {
    assert.ok(tokenValue('z-critical') > tokenValue('z-suite-menu'),
        '--z-critical must clear the topmost suite layer');
    assert.ok(tokenValue('z-suite-popover') > tokenValue('z-banner'),
        'suite chrome has to clear every chat layer, banner included');
    assert.ok(tokenValue('z-suite-popover') < tokenValue('z-suite-panel'),
        'docked panels paint above anchored popovers');
    assert.ok(tokenValue('z-suite-panel') < tokenValue('z-suite-menu'),
        'menus and hover cards paint above docked panels');
});
