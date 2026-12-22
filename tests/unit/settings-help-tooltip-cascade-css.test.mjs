/**
 * Settings help-tooltip badge cascade guard.
 *
 * `.setting-tooltip` (settings.css) paints its "?" glyph with `--bg-primary`
 * on a `--text-muted` fill so the 11px badge clears AA in every theme. But
 * the generic `.settings-card p` typography rule (cards.css, specificity
 * 0,1,1) outbids the badge's own class rule (0,1,0) and repaints the glyph
 * with `--text-secondary`: oklch(35%) on the oklch(45%) fill is 1.53:1 in
 * the light theme, and just as unreadable in the dark ones. The generic
 * paragraph ink must not match the badge. The badge rule itself must keep
 * using the theme tokens -- no hard-coded dark hex may return.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM construction or
 * deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const cards = strip(read('../../src/css/components/cards.css'));
const settings = strip(read('../../src/css/features/settings.css'));
const variables = strip(read('../../src/css/base/variables.css'));
const html = read('../../src/settings.html');

/** First rule whose selector list contains `anchor`: prelude + block. */
function ruleFor(source, anchor) {
    const at = source.indexOf(anchor);
    assert.notEqual(at, -1, `missing CSS rule anchored at ${anchor}`);
    const open = source.indexOf('{', at);
    const close = source.indexOf('}', open);
    assert.ok(open > -1 && close > open, `unbalanced CSS block for ${anchor}`);
    return {
        prelude: source.slice(source.lastIndexOf('}', open) + 1, open),
        block: source.slice(open + 1, close),
    };
}

/** Every rule (incl. inside at-rules) whose prelude contains `anchor`. */
function rulesFor(source, anchor) {
    const rules = [];
    let at = source.indexOf(anchor);
    while (at !== -1) {
        const open = source.indexOf('{', at);
        if (open === -1) break;
        const close = source.indexOf('}', open);
        if (close === -1) break;
        rules.push({
            prelude: source.slice(source.lastIndexOf('}', open) + 1, open),
            block: source.slice(open + 1, close),
        });
        at = source.indexOf(anchor, close);
    }
    return rules;
}

/**
 * Whether a simple selector would match the "?" badge sitting inside a
 * `.settings-card`: it must require `.settings-card`, match a paragraph, and
 * not exclude `.setting-tooltip` through `:not()`.
 */
function matchesBadgeInCard(selector) {
    const bare = selector.replace(/:not\([^)]*\)/g, '');
    if (!bare.includes('.settings-card')) return false;
    if (!/(^|[\s>+~])p\b/.test(bare.trim())) return false;
    const exclusions = [...selector.matchAll(/:not\(([^)]*)\)/g)]
        .flatMap((m) => m[1].split(','))
        .map((s) => s.trim());
    return !exclusions.includes('.setting-tooltip');
}

const badgeRule = ruleFor(settings, '.setting-tooltip');

test('the generic settings-card paragraph ink no longer repaints the help badge', () => {
    const offenders = [];
    for (const rule of rulesFor(cards, '.settings-card p')) {
        if (!/(^|[;\s])color\s*:/.test(rule.block)) continue;
        for (const selector of rule.prelude.split(',').map((s) => s.trim())) {
            if (matchesBadgeInCard(selector)) offenders.push(selector);
        }
    }
    assert.deepEqual(
        offenders,
        [],
        `these selectors outbid the badge and collapse its themed ink: ${offenders.join(', ')}`,
    );
});

test('the help badge keeps the themed fill/ink pair and no hard-coded dark hex', () => {
    assert.match(badgeRule.block, /background:\s*var\(--text-muted\)\s*;/,
        'badge fill must follow the theme-muted token');
    assert.match(badgeRule.block, /color:\s*var\(--bg-primary\)\s*;/,
        'badge glyph must use theme-aware page ink');
    assert.doesNotMatch(badgeRule.block, /#[0-9a-f]{3,8}\b/i,
        'no hard-coded hex may return to the badge rule');
});

test('both badge tokens exist in the light theme', () => {
    const lightAt = variables.indexOf('[data-theme="light"]');
    assert.notEqual(lightAt, -1, 'light theme block missing');
    const light = variables.slice(lightAt, variables.indexOf('}', lightAt));
    assert.match(light, /--text-muted:/, 'badge fill token must exist in the light theme');
    assert.match(light, /--bg-primary:/, 'badge ink token must exist in the light theme');
});

test('the badge really renders inside a settings card in Voice settings', () => {
    const voice = html.indexOf('<section id="voice-section"');
    assert.notEqual(voice, -1, 'voice settings section missing');
    const tooltip = html.indexOf('<p class="setting-tooltip"', voice);
    assert.notEqual(tooltip, -1, 'help badge missing from the Voice section');
    const before = html.slice(voice, tooltip);
    assert.match(before, /class="settings-card"/, 'badge must sit inside a settings card');
    assert.ok(!before.includes('</section>'), 'badge must stay inside the Voice section');
});
