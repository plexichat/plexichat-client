/**
 * WCAG 1.4.1 (Use of Color) regression for the active PlexiBoard canvas tool
 * (`.plexiboard-tool.is-active` in src/css/features/artifacts.css).
 *
 * renderToolPalette()/setActiveTool() toggle `.is-active` and set aria-pressed,
 * but the caption, icon and shortcut are byte-identical in either state and the
 * active rule only changed text colour, border colour and the background wash;
 * hover paints a neutral wash. A greyscale or colour-blind sighted reader could
 * not tell which tool was active (the ARIA attribute only helps assistive tech).
 * The fix pins a small Phosphor check glyph after the shortcut as a shape cue
 * and leaves every original colour token and the tool geometry untouched.
 *
 * Scalar string/attribute assertions only — no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
);

/** Brace-balanced declaration body of the exact selector at a line start. */
function ruleBody(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const active = '.plexiboard-tool.is-active';

test('active tool keeps its original colour tokens (no restyle)', () => {
    const rule = ruleBody(active);
    assert.equal(/color:\s*#b78bff\s*;/.test(rule), true,
        'the accent ink must stay untouched');
    assert.equal(/border-color:\s*rgb\(175 122 255 \/ 0\.4\)\s*;/.test(rule), true,
        'the accent border must stay untouched');
    assert.equal(/background:\s*rgb\(175 122 255 \/ 0\.12\)\s*;/.test(rule), true,
        'the accent wash must stay untouched');
    assert.equal(/background:\s*var\(--bg-hover\)\s*;/.test(ruleBody('.plexiboard-tool:hover:not(:disabled)')), true,
        'hover still paints only a neutral wash');
});

test('active carries no shape or typographic cue of its own', () => {
    const rule = ruleBody(active);
    assert.equal(/(box-shadow|outline|font-weight|transform|text-decoration)\s*:/.test(rule), false,
        'the active rule itself must carry no shape/typographic cue');
});

test('active tool exposes a Phosphor check glyph as a non-colour cue', () => {
    const cue = ruleBody(`${active}::after`);
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('color: #b78bff;'), true,
        'reuse the existing active-tool ink token');
    assert.equal(cue.includes('margin-left: 2px;'), true,
        'the glyph sits just after the shortcut caption');
});

test('inactive and hovered tools carry no glyph cue', () => {
    assert.equal(ruleBody('.plexiboard-tool').includes('\\f33e'), false,
        'the base tool rule must carry no glyph cue');
    assert.equal(ruleBody('.plexiboard-tool:hover:not(:disabled)').includes('\\f33e'), false,
        'the hover rule must carry no glyph cue');
});
