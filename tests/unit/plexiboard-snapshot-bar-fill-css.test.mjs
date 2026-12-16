/**
 * PlexiBoard snapshot progress bar / fill.
 *
 * renderSnapshotProgress() in operation-panel.js builds a
 * role="progressbar" track (.plexiboard-snapshot-bar) with an inline
 * width-% fill (.plexiboard-snapshot-fill), but neither class had a CSS
 * rule anywhere: the empty fill had no height or background and the
 * track had no height or surface, so the bar rendered zero-height and
 * invisible in every theme despite the ARIA value and percent label.
 * The sibling sync indicator in the same file
 * (.plexiboard-sync-progress / .plexiboard-sync-fill) carries the full
 * treatment. Give the snapshot bar the same token-backed track and
 * fill, and redraw the fill with Highlight under forced-colors, where
 * the author accent fill and tertiary track both collapse to Canvas
 * and the fill would vanish against the track.
 *
 * Tests inspect the stylesheet (and the progress wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
);
const operationPanelJs = readFileSync(
    new URL('../../src/js/suite/apps/plexiboard/operation-panel.js', import.meta.url),
    'utf8',
);

const barSelector = '.plexiboard-snapshot-bar';
const fillSelector = '.plexiboard-snapshot-fill';
const syncBarSelector = '.plexiboard-sync-progress';
const syncFillSelector = '.plexiboard-sync-fill';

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

test('snapshot bar and fill are the live progressbar wiring', () => {
    assert.equal(
        operationPanelJs.includes("el('div', 'plexiboard-snapshot-bar')"), true,
        'renderSnapshotProgress builds the .plexiboard-snapshot-bar track');
    assert.equal(
        operationPanelJs.includes("bar.setAttribute('role', 'progressbar');"), true,
        'the track carries progressbar semantics');
    assert.equal(
        operationPanelJs.includes("el('div', 'plexiboard-snapshot-fill')"), true,
        'renderSnapshotProgress builds the .plexiboard-snapshot-fill fill');
    assert.equal(
        operationPanelJs.includes('fill.style.width = `${model.percent}%`;'), true,
        'the fill width is driven inline by the snapshot percent');
});

test('normal theme gives the snapshot bar the sibling sync track and fill treatment', () => {
    const bar = ruleFor(css, barSelector);
    const fill = ruleFor(css, fillSelector);
    const syncBar = ruleFor(css, syncBarSelector);
    const syncFill = ruleFor(css, syncFillSelector);

    assert.equal(bar.includes('height: 4px;'), true,
        'the snapshot track has a real height instead of collapsing to zero');
    assert.equal(bar.includes('background: var(--bg-tertiary);'), true,
        'the snapshot track paints the same surface as the sync track');
    assert.equal(bar.includes('overflow: hidden;'), true,
        'the snapshot fill is clipped to the track like the sync fill');
    assert.equal(fill.includes('height: 100%;'), true,
        'the snapshot fill fills the track height');
    assert.equal(fill.includes('background: var(--accent);'), true,
        'the snapshot fill is painted with the accent token');
    assert.equal(fill.includes('transition: width var(--transition);'), true,
        'the snapshot fill tweens width on the motion token like the sync fill');
    assert.equal(syncBar.includes('height: 4px;') && syncFill.includes('height: 100%;'), true,
        'the sibling sync track/fill geometry this mirrors is unchanged');
});

test('forced-colors redraws the snapshot fill with Highlight', () => {
    const block = forcedColorsBlockFor(css, fillSelector);
    const fill = ruleFor(block, fillSelector);

    assert.equal(/background:\s*Highlight\s*;/.test(fill), true,
        'Highlight keeps the fill visible when the accent fill and tertiary track collapse to Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const fill = ruleFor(css, fillSelector);
    assert.equal(fill.includes('background: var(--accent);'), true,
        'the base fill rule still uses its author accent token');
    assert.equal(fill.includes('Highlight'), false,
        'the base fill rule gained no system colour outside forced-colors');

    const fillIndex = css.indexOf(`${fillSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', fillIndex);
    assert.equal(mediaIndex > fillIndex, true,
        'the forced-colors block must come after the base fill rule');
});
