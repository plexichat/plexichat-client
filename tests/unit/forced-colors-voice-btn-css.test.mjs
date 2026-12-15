/**
 * Windows High Contrast / `forced-colors: active` pressed voice-toggle
 * regression.
 *
 * `.voice-btn.active` is the pressed state of the Push-to-Talk / Video /
 * Screen-share buttons in the voice panel (voice/media.js toggles
 * `.active` and mirrors `aria-pressed`): an author `--error` fill, the
 * themed `--bg-primary` ink and an inset `box-shadow` bottom bar. The
 * base button sets `border: none` and each control keeps the same
 * Phosphor glyph whether on or off, so forced-colors collapses the fill
 * to Canvas, the ink to CanvasText and strips the box-shadow bar - the
 * pressed control becomes visually identical to its idle siblings.
 * Re-audit after the PlexiSum conflict-choice fix (5e3f0737) and the
 * PlexiStash view-toggle fix (adca7be4): the PlexiScript toolbar,
 * PlexiScribe ribbon/find-option, PlexiSum format and whiteboard tool
 * toggles, the launcher and PlexiStash view toggles, and the PlexiStash
 * sidebar view item already redraw in forced-colors; the user-panel
 * mic/deafen toggles swap their slash glyphs, which survives; the voice
 * panel PTT/Video/Screen-share toggles did not.
 *
 * buttons.css now redraws the pressed toggle with Highlight /
 * HighlightText plus a real 2px CanvasText border (the edge other
 * border-none pressed controls use in forced-colors); the fixed 36x36px
 * box is border-box under the global reset, so the outer geometry is
 * unchanged. The normal theme is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const mediaJs = readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

const baseSelector = '.voice-btn';
const activeSelector = '.voice-btn.active';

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

test('active is the live pressed marker on the voice panel toggles', () => {
    assert.equal(mediaJs.includes("pttBtn?.classList.toggle('active', !!this._pttMode);"), true,
        'voice/media.js toggles .active on the Push-to-Talk button');
    assert.equal(mediaJs.includes("pttBtn?.setAttribute('aria-pressed', String(!!this._pttMode));"), true,
        'voice/media.js mirrors aria-pressed for Push-to-Talk');
    assert.equal(mediaJs.includes("videoBtn?.classList.toggle('active', this.isVideoEnabled);"), true,
        'voice/media.js toggles .active on the Video button');
    assert.equal(mediaJs.includes("videoBtn?.setAttribute('aria-pressed', String(!!this.isVideoEnabled));"), true,
        'voice/media.js mirrors aria-pressed for Video');
    assert.equal(mediaJs.includes("screenBtn?.classList.toggle('active', this.isScreenSharing);"), true,
        'voice/media.js toggles .active on the Screen-share button');
    assert.equal(mediaJs.includes("screenBtn?.setAttribute('aria-pressed', String(!!this.isScreenSharing));"), true,
        'voice/media.js mirrors aria-pressed for Screen-share');
    assert.equal(mediaJs.includes('ph ph-keyboard'), true,
        'the Push-to-Talk glyph is fixed per control, so it cannot signal state');
    assert.equal(mediaJs.includes('ph ph-video-camera'), true,
        'the Video glyph is fixed per control, so it cannot signal state');
    assert.equal(mediaJs.includes('ph ph-monitor'), true,
        'the Screen-share glyph is fixed per control, so it cannot signal state');
});

test('normal-theme toggle carries border: none and marks pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: none;'), true,
        'the idle voice button has no border edge of its own');
    assert.equal(/width:\s*36px\s*;/.test(base), true,
        'the voice button keeps its fixed 36px width');
    assert.equal(/height:\s*36px\s*;/.test(base), true,
        'the voice button keeps its fixed 36px height');
    assert.equal(active.includes('background: var(--error);'), true,
        'the pressed fill is an author colour that collapses to Canvas');
    assert.equal(active.includes('color: var(--bg-primary);'), true,
        'the pressed ink is the author themed token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 currentcolor\s*;/.test(active), true,
        'the pressed bar is an inset box-shadow, which forced-colors strips');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the pressed toggle declares no border of its own');
});

test('forced-colors redraws the pressed toggle with system colours at the same box geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed voice toggle');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed toggle a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'glyph ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 2px CanvasText border matches the edge other border-none pressed controls use');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--error);'), true,
        'the base rule still uses its original author fill');
    assert.equal(active.includes('Highlight'), false,
        'the base rule gained no system colours outside forced-colors');
});
