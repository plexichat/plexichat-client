/**
 * Windows High Contrast / `forced-colors: active` emphasized preview
 * topbar item regression.
 *
 * `.layout-mode-preview.next-preview .preview-topbar-item:first-child`
 * is the first of three empty dots in the Horizontal Bar (next-preview)
 * layout-mode mock in settings.html; the dots illustrate the servers in
 * the horizontal top bar and the first is emphasized as the current
 * server. The normal-theme marking is only its author `--accent`
 * background at 0.7 opacity against the idle items' muted background at
 * 0.5 opacity, and no item declares a border, outline, icon or label.
 * Forced-colors collapses both backgrounds (and the topbar behind them)
 * to Canvas, so the emphasized dot becomes indistinguishable from its
 * idle siblings - the same collapse the `.preview-channel.active`
 * redraw in settings.css, the `.preview-mobile-nav-item.active` redraw
 * in settings.css and the real `body.mobile-layout
 * .mobile-nav-item.active` redraw in responsive.css already removed.
 * Audit at those fixes: the real mobile nav item redraws where
 * displayed (only under body.mobile-layout), the preview mobile-nav
 * pill and channel bar redraw, and the layout-card radio selection
 * pins a check glyph; the preview topbar dot did not. The
 * `.preview-server-icon` emphasis is out of scope: the next-preview
 * mock hides the server sidebar and no classic-preview markup is
 * rendered, so those icons are never displayed.
 *
 * settings.css now redraws the emphasized dot with a Highlight fill at
 * full opacity inside forced-colors; neither property adds a box, so
 * preview geometry and the normal theme are unchanged.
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

const baseSelector = '.layout-mode-preview .preview-topbar-item';
const activeSelector =
    '.layout-mode-preview.next-preview .preview-topbar-item:first-child';
const hiddenSidebarSelector =
    '.layout-mode-preview.next-preview .preview-server-sidebar';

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

test('emphasized dot is the current-server marker in the preview mock', () => {
    assert.equal(settingsHtml.includes('layout-mode-preview next-preview'), true,
        'settings.html renders the Horizontal Bar preview mock');
    assert.equal(settingsHtml.includes('value="next"'), true,
        'the preview mock belongs to the Horizontal Bar layout-mode radio card');
    assert.equal(settingsHtml.split('class="preview-topbar-item"').length - 1, 3,
        'settings.html renders three empty topbar dots, so background is their only marking');
    assert.equal(settingsHtml.includes('classic-preview'), false,
        'no classic-preview mock is rendered for the server sidebar icons');
});

test('normal-theme dots carry no border or outline cue', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('background: var(--text-muted);'), true,
        'the idle dot marking is an author background that collapses to Canvas');
    assert.equal(base.includes('opacity: 0.5;'), true,
        'the idle dot marking is only a dimmer opacity of that background');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(base), false,
        'the idle dot has no shape cue of its own');
    assert.equal(active.includes('background: var(--accent);'), true,
        'the emphasized marking is an author accent background that collapses to Canvas');
    assert.equal(active.includes('opacity: 0.7;'), true,
        'the emphasized marking is only a stronger opacity of that background');
    assert.equal(/(^|[{;])\s*(border|outline)\s*:/.test(active), false,
        'the emphasized dot declares no border or outline of its own');
    assert.equal(active.includes('Highlight'), false,
        'the base emphasized rule gained no system colours outside forced-colors');
});

test('forced-colors redraws the emphasized preview topbar dot on a Highlight fill', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the emphasized preview topbar dot');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight distinguishes the emphasized dot from the Canvas idle dots');
    assert.equal(/opacity:\s*1\s*;/.test(block), true,
        'full opacity replaces the collapsed 0.7 author-opacity marking');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.equal(/box-shadow\s*:/.test(block), false,
        'the redraw must not depend on box-shadow, which forced-colors strips');
});

test('server sidebar icons stay out of scope because the mock hides them', () => {
    const hidden = ruleFor(css, hiddenSidebarSelector);

    assert.equal(/display:\s*none\s*;/.test(hidden), true,
        'the next-preview mock hides the server sidebar, so its icons are not displayed');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base emphasized rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent);'), true,
        'the base rule still uses its original author accent background');
    assert.equal(active.includes('opacity: 0.7;'), true,
        'the base rule still uses its original opacity');
});
