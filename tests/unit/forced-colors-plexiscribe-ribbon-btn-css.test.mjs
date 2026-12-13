/**
 * Windows High Contrast / `forced-colors: active` pressed PlexiScribe
 * ribbon tool-button regression.
 *
 * `.ribbon-btn.active` is the pressed state of the ribbon toggles
 * (toolbar/a11y.js syncs `aria-pressed` from the `.active` class): a
 * translucent accent wash (`rgb(99, 102, 241, 0.15)`), an alpha accent
 * border (0.3) and `--accent-ink`. The idle button carries
 * `border: 1px solid transparent`. Only background-color keeps its alpha
 * channel under forced-colors; border colours have no such exemption, so
 * the idle transparent edge is forced to an opaque CanvasText box on
 * every button, the active wash keeps only its 0.15 alpha over Canvas,
 * and the active ink/border collapse to the same CanvasText - the
 * pressed toggle becomes visually identical to idle. This is the
 * ribbon-button sibling of the find-option pressed-state fix in the same
 * stylesheet and of the ribbon-tab fix (b0d510fc); the tab fix left the
 * toggles inside the panels untouched. The track-changes toggle carries
 * its own later author rule (0.25-alpha wash, pale ink), so its
 * forced-colors selector is spelled one class stronger to beat it.
 *
 * plexiscribe.css now redraws the pressed button with
 * Highlight / HighlightText plus a real 1px CanvasText border (the same
 * 1px edge every button carries) and repaints the label span, whose
 * `--text-muted` ink would otherwise be forced to CanvasText on the
 * Highlight fill. The normal theme is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const a11yJs = readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/a11y.js', import.meta.url),
    'utf8',
);

const baseSelector = '.ribbon-btn';
const activeSelector = '.ribbon-btn.active';
const trackSelector = '.plexiscribe-ribbon [data-action="track-changes"].active';
const trackForcedSelector =
    '.plexiscribe-ribbon .ribbon-btn[data-action="track-changes"].active';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, sel) {
    const marker = `${sel} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        assert.notEqual(at, -1, `${sel} not found`);
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        const open = source.indexOf('{', at);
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
    throw new Error(`${sel} not found`);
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

test('normal-theme buttons reserve a transparent 1px edge and mark pressed with alpha tones only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border: 1px solid transparent;'), true,
        'the idle button reserves its edge with a transparent 1px border');
    assert.equal(active.includes('background: rgb(99, 102, 241, 0.15);'), true,
        'the pressed wash is a translucent accent tint');
    assert.equal(active.includes('border-color: rgb(99, 102, 241, 0.3);'), true,
        'the pressed edge is only an alpha border repaint');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the pressed ink is the author accent-ink token');
    assert.equal(/border:\s/.test(active), false,
        'the pressed button declares no border width of its own');

    const track = ruleFor(css, trackSelector);
    assert.equal(track.includes('background: rgb(99 102 241 / 0.25);'), true,
        'track-changes carries its own translucent wash that must also survive');
});

test('forced-colors redraws the pressed button and its label with system colours at the same 1px geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed ribbon button');
    assert.equal(block.includes(trackForcedSelector), true,
        'track-changes is listed at (0,4,0) so its later (0,3,0) author wash cannot win');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed button a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'button ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a real 1px CanvasText border matches the edge every button already carries');
    assert.equal(/\.ribbon-btn\.active span/.test(block), true,
        'the label span rule is repainted inside forced-colors');
    assert.equal(/span\s*\{[^}]*color:\s*HighlightText\s*;/.test(block), true,
        'the --text-muted label ink must not be forced to CanvasText on the Highlight fill');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base pressed-button rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the base pressed rule still uses its original author ink');
    assert.equal(/Highlight/.test(active), false,
        'no system colour leaked into the normal-theme pressed rule');
    assert.equal(/Highlight/.test(ruleFor(css, baseSelector)), false,
        'no system colour leaked into the normal-theme idle rule');
});

test('the pressed state is the live aria-pressed toggle state', () => {
    assert.equal(
        /el\.classList\.toggle\('active',\s*!!active\)/.test(a11yJs), true,
        'setToggleActive drives the .active class this rule redraws');
    assert.equal(
        /el\.setAttribute\('aria-pressed',\s*active \? 'true' : 'false'\)/.test(a11yJs), true,
        'the same toggle syncs aria-pressed, so the visual state must stay readable');
});
