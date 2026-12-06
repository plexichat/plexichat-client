/**
 * Reduced-motion coverage for the suite stylesheets we own.
 *
 * PlexiSum, its Univer theme and PlexiStash all animate hover surfaces / panel
 * entrances. Those tweens are decorative — the end state (a highlighted row,
 * an open panel) carries the meaning — so every one of them must be disabled
 * under `prefers-reduced-motion: reduce`. This test parses the CSS instead of
 * matching a handful of strings, so a newly added animation without a guard
 * fails by name.
 *
 * launcher.css is co-owned with another workstream; its one unguarded pair of
 * keyframe animations is neutralised by the safety net in
 * suite-workspace-fixes.css (asserted explicitly below) rather than by editing
 * that owner's file.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

const SHEETS = [
    'src/css/suite/plexisum.css',
    'src/css/suite/plexisum-univer.css',
    'src/css/suite/plexistash.css',
];

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
const normalize = (selector) => selector.replace(/::[\w-]+(\([^)]*\))?/g, '').replace(/\s+/g, ' ').trim();

/** Parse style rules with their at-rule context (enough for @media/@keyframes). */
function parseRules(css) {
    const clean = stripComments(css);
    const rules = [];
    const stack = [];
    let pending = '';
    let i = 0;
    while (i < clean.length) {
        const ch = clean[i];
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
        let end = i;
        let depth = 0;
        for (; end < clean.length; end += 1) {
            if (clean[end] === '{') depth += 1;
            else if (clean[end] === '}') {
                depth -= 1;
                if (depth === 0) break;
            }
        }
        const declarations = [];
        for (const match of clean.slice(i + 1, end).matchAll(/(?:^|;)\s*([-\w]+)\s*:\s*([^;]+)/g)) {
            declarations.push({ prop: match[1].toLowerCase(), value: match[2].trim() });
        }
        rules.push({
            selector: prelude,
            declarations,
            insideReduced: stack.some((atRule) => /prefers-reduced-motion\s*:\s*reduce/.test(atRule)),
            insideKeyframes: stack.some((atRule) => /@keyframes/.test(atRule)),
        });
        i = end + 1;
    }
    return rules;
}

/** Selector/property pairs that animate and have no matching reduced-motion rule. */
function unguarded(css) {
    const rules = parseRules(css);
    const guards = rules.filter((rule) => rule.insideReduced);
    const animated = rules.filter((rule) =>
        !rule.insideReduced && !rule.insideKeyframes && rule.selector
        && rule.declarations.some((declaration) =>
            (declaration.prop === 'animation' || declaration.prop === 'transition')
            && !/^none\b/i.test(declaration.value)));

    const missing = [];
    for (const rule of animated) {
        for (const prop of ['animation', 'transition']) {
            if (!rule.declarations.some((declaration) =>
                declaration.prop === prop && !/^none\b/i.test(declaration.value))) continue;
            for (const selector of rule.selector.split(',')) {
                const target = normalize(selector);
                const covered = guards.some((guard) =>
                    guard.selector.split(',').some((candidate) => normalize(candidate) === target)
                    && guard.declarations.some((declaration) =>
                        declaration.prop === prop && /^none\b/i.test(declaration.value)));
                if (!covered) missing.push(`${target} (${prop})`);
            }
        }
    }
    return { missing, animated, guards };
}

for (const file of SHEETS) {
    test(`${file}: every animated surface is guarded`, () => {
        const { missing, animated, guards } = unguarded(read(file));
        assert.ok(animated.length > 0, `${file}: no animated rules found — the audit is not looking at the sheet`);
        assert.ok(guards.length > 0, `${file}: no prefers-reduced-motion block found`);
        assert.deepEqual(
            missing,
            [],
            `${file}: these animated surfaces have no reduced-motion guard. ` +
            'Add their selector to the @media (prefers-reduced-motion: reduce) block with `none`.',
        );
    });
}

test('PlexiSum disables every hover fade under reduced motion', () => {
    const css = read('src/css/suite/plexisum.css');
    const start = css.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.notEqual(start, -1);
    const block = css.slice(start, css.indexOf('\n}', start) + 2);
    for (const selector of [
        '.plexisum-sheet-tab',
        '.plexisum-sheet-add',
        '.plexisum-context-menu button',
        '.plexisum-format-btn',
        '.plexisum-datahub-card',
    ]) {
        assert.ok(block.includes(selector), `missing ${selector} in the reduced-motion block`);
    }
    assert.match(block, /transition:\s*none/);
});

test('PlexiStash disables its panel entrance animation and card transitions', () => {
    const css = read('src/css/suite/plexistash.css');
    const start = css.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.notEqual(start, -1);
    const block = css.slice(start);
    assert.match(block, /\.plexistash-panel\s*\{[^}]*animation:\s*none/);
    assert.match(block, /\.plexistash-file-card,[\s\S]*?\.plexistash-viewer-stage\s*\{[^}]*transition:\s*none/);
});

test('the shared fixes file covers launcher animations that lack their own guard', () => {
    const fixes = read('src/css/features/suite-workspace-fixes.css');
    const launcher = read('src/css/suite/launcher.css');
    const start = fixes.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.notEqual(start, -1, 'suite-workspace-fixes.css must carry the reduced-motion safety net');
    const block = fixes.slice(start);
    assert.match(block, /\.plexisuite-skeleton::after[\s\S]*?animation:\s*none/);
    assert.match(block, /\.plexisuite-dialog\s*\{[^}]*animation:\s*none/);

    // These are the two launcher keyframes with no guard in that file. If the
    // launcher owner adds their own guard, the net is harmless duplication.
    assert.match(launcher, /animation:\s*plexisuite-skeleton-shimmer/);
    assert.match(launcher, /animation:\s*plexisuite-dialog-in/);
});

test('the audit rejects a synthetic unguarded animation (self-test)', () => {
    const bad = unguarded('.widget { transition: opacity 120ms ease; }\n@keyframes spin { to { transform: rotate(1turn); } }');
    assert.deepEqual(bad.missing, ['.widget (transition)']);
    const fixed = unguarded(
        '.widget { transition: opacity 120ms ease; }\n'
        + '@media (prefers-reduced-motion: reduce) { .widget { transition: none; } }',
    );
    assert.deepEqual(fixed.missing, []);
});
