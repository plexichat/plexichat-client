/**
 * Windows High Contrast / `forced-colors: active` active preview channel
 * bar regression.
 *
 * `.layout-mode-preview .preview-channel.active` is the second of three
 * empty bars in the Horizontal Bar (next-preview) layout-mode mock in
 * settings.html; it illustrates the current channel in the channel
 * sidebar. The normal-theme marking is only its author `--accent`
 * background at 0.7 opacity against the idle bars' muted background at
 * 0.3 opacity, and no bar declares a border, outline, icon or label.
 * Forced-colors collapses both backgrounds (and the sidebar behind them)
 * to Canvas, so the active bar becomes indistinguishable from its idle
 * siblings - the same collapse the `.preview-mobile-nav-item.active`
 * redraw in settings.css and the real
 * `body.mobile-layout .mobile-nav-item.active` redraw in responsive.css
 * already removed. Audit at that fix: the real mobile nav item redraws
 * where displayed (only under body.mobile-layout), the layout-card radio
 * selection pins a check glyph, and the preview mobile-nav pill redraws;
 * the preview channel bar did not. The positional topbar/server-icon
 * emphasis carries no active state and is out of scope.
 *
 * settings.css now redraws the active bar with a Highlight fill at full
 * opacity inside forced-colors; neither property adds a box, so preview
 * geometry and the normal theme are unchanged.
 *
 * Tests inspect the stylesheet (and the preview wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const settingsHtml = readFileSync(
    new URL('../../src/settings.html', import.meta.url),
    'utf8',
);

const baseSelector = '.layout-mode-preview .preview-channel';
const activeSelector = '.layout-mode-preview .preview-channel.active';

/** Declaration body for the first exact selector prelude (brace-balanced). */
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

test('active bar is the current marker in the layout-mode preview mock', () => {
    assert.equal(settingsHtml.includes('class="preview-channel active"'), true,
        'settings.html renders the second preview channel bar active');
    assert.equal(settingsHtml.includes('value="next"'), true,
        'the preview mock belongs to the Horizontal Bar layout-mode radio card');
    assert.equal(settingsHtml.includes('preview-channel'), true,
        'each bar is an empty div, so background is its only marking');
});

test('normal-theme bars carry no border or outline cue', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('background: var(--text-muted);'), true,
        'the idle bar marking is an author background that collapses to Canvas');
    assert.equal(base.includes('opacity: 0.3;'), true,
        'the idle bar marking is only a dimmer opacity of that background');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(base), false,
        'the idle bar has no shape cue of its own');
    assert.equal(active.includes('background: var(--accent);'), true,
        'the active marking is an author accent background that collapses to Canvas');
    assert.equal(active.includes('opacity: 0.7;'), true,
        'the active marking is only a stronger opacity of that background');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(active), false,
        'the active bar declares no border or outline of its own');
    assert.equal(active.includes('Highlight'), false,
        'the base active rule gained no system colours outside forced-colors');
});

test('forced-colors redraws the active preview channel bar on a Highlight fill', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the active preview channel bar');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight distinguishes the active bar from the Canvas idle bars');
    assert.equal(/opacity:\s*1\s*;/.test(block), true,
        'full opacity replaces the collapsed 0.7 author-opacity marking');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(/box-shadow\s*:/.test(block), false,
        'the redraw must not depend on box-shadow, which forced-colors strips');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent);'), true,
        'the base rule still uses its original author accent background');
    assert.equal(active.includes('opacity: 0.7;'), true,
        'the base rule still uses its original opacity');
});
