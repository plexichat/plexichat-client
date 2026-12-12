/**
 * Windows High Contrast / `forced-colors: active` pressed PlexiSum
 * formatting-toolbar toggle regression.
 *
 * `.plexisum-format-btn.is-active` is the pressed state of the Bold /
 * Italic / Underline and alignment toggles (workspace/format-aria.js syncs
 * `aria-pressed` from the `.is-active` class): an author `--accent-soft`
 * wash, an accent `border-color` and `--accent-ink`, plus an inset bottom
 * bar drawn with `box-shadow`. The idle button carries only
 * `border: 1px solid transparent`. Border colours have no alpha exemption
 * under forced-colors, so the idle transparent edge is forced to an opaque
 * CanvasText box on every button; the active wash collapses to Canvas, its
 * ink/border to CanvasText, and the inset box-shadow bar is stripped - the
 * pressed toggle becomes visually identical to idle. This is the
 * formatting-toolbar sibling of the PlexiScribe ribbon-button fix
 * (dfa46fce) and of the sheet-tab fix in the same stylesheet; the sheet-tab
 * fix left the format toggles below it untouched.
 *
 * plexisum.css now redraws the pressed button with Highlight /
 * HighlightText plus a real 1px CanvasText border (the same 1px edge every
 * button already carries, so the geometry is unchanged). The normal theme
 * is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url),
    'utf8',
);
const formatAriaJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/format-aria.js', import.meta.url),
    'utf8',
);
const surfaceJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url),
    'utf8',
);

const baseSelector = '.plexisum-format-btn';
const activeSelector = '.plexisum-format-btn.is-active';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

/** Body of the forced-colors media block whose prelude text covers `sel`. */
function forcedColorsBlockFor(source, sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = source.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = source.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('is-active is the live pressed marker on the format toggles', () => {
    assert.equal(formatAriaJs.includes("button.setAttribute('aria-pressed', value);"), true,
        'the format toggles sync aria-pressed from their visual state');
    assert.equal(surfaceJs.includes("button.className = 'plexisum-format-btn';"), true,
        'the formatting toolbar builds .plexisum-format-btn toggles');
    assert.equal(surfaceJs.includes('setFormatPressed(button, false);'), true,
        'the toggles start unpressed');
});

test('normal-theme buttons reserve a transparent 1px edge and mark pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: 1px solid transparent;'), true,
        'the idle button reserves its edge with a transparent 1px border');
    assert.equal(active.includes('background: var(--accent-soft, var(--bg-hover));'), true,
        'the pressed wash is an author token that collapses to Canvas');
    assert.equal(active.includes('border-color: var(--accent);'), true,
        'the pressed edge is only a border-color repaint');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the pressed ink is the author accent-ink token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentcolor\s*;/.test(active), true,
        'the non-colour cue is an inset box-shadow bar, which forced-colors strips');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the pressed button declares no border width of its own');
});

test('forced-colors redraws the pressed button with system colours at the same 1px geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed format button');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed button a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'button ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a real 1px CanvasText border matches the edge every button already carries');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent-soft, var(--bg-hover));'), true,
        'the base rule still uses its original author wash token');
    assert.equal(active.includes('border: 1px'), false,
        'the base rule gained no real border outside forced-colors');
});
