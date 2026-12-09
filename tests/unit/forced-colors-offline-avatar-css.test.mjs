/**
 * Windows High Contrast / `forced-colors: active` regression for the offline
 * member avatar. members.css de-emphasises an offline member's avatar with an
 * author `filter`, but a parent filter also desaturates the forced-colors
 * system colour of the nested presence dot. The sibling presence indicators
 * already have a system-colour mapping; the avatar needs one too. The fallback
 * must drop the filter and keep the cue as a dashed system-colour edge, with
 * normal theming left exactly as authored. Scalar/attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);

const AVATAR = '.member-item.is-offline .member-avatar';

/** Declaration bodies of every `@media (forced-colors: active)` block. */
function forcedColorsBlocks(source) {
    const blocks = [];
    const needle = '@media (forced-colors: active)';
    let from = 0;
    for (;;) {
        const start = source.indexOf(needle, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'malformed forced-colors rule');
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors media block');
        blocks.push(source.slice(open + 1, end));
        from = end + 1;
    }
    assert.ok(blocks.length >= 2, 'expected the sibling and avatar forced-colors blocks');
    return blocks;
}

/** All declaration bodies for an exact selector inside a source fragment. */
function ruleBodies(source, selector) {
    const bodies = [];
    let from = 0;
    for (;;) {
        const at = source.indexOf(selector, from);
        if (at === -1) break;
        const open = source.indexOf('{', at);
        assert.notEqual(open, -1, `malformed rule for ${selector}`);
        const close = source.indexOf('}', open);
        assert.notEqual(close, -1, `unterminated rule for ${selector}`);
        bodies.push(source.slice(open + 1, close));
        from = close + 1;
    }
    return bodies;
}

test('normal theme keeps the offline avatar desaturation byte-for-byte', () => {
    const outside = css.split('@media (forced-colors: active)')[0];
    const bodies = ruleBodies(outside, AVATAR);
    assert.equal(bodies.length, 1, 'one normal-theme offline avatar rule');
    const body = bodies[0];
    assert.equal(/filter:\s*saturate\(0\.55\)\s*;/.test(body), true,
        'the author desaturation is unchanged in normal mode');
    assert.equal(/opacity:\s*0\.85\s*;/.test(body), true,
        'the recede opacity is unchanged in normal mode');
});

test('forced-colors drops the parent filter and adds a non-colour offline cue', () => {
    const scoped = forcedColorsBlocks(css).flatMap((block) => ruleBodies(block, AVATAR));
    assert.equal(scoped.length, 1, 'exactly one forced-colors rule for the offline avatar');
    const body = scoped[0];
    assert.equal(/filter:\s*none\s*;/.test(body), true,
        'a parent filter would desaturate the nested system-coloured dot');
    assert.equal(/outline:\s*1px\s+dashed\s+GrayText\s*;/.test(body), true,
        'a dashed system-colour edge preserves the inactive cue by shape');
    assert.equal(/saturate\(|grayscale\(/.test(body), false,
        'no colour-based cue may remain in forced-colors');
});

test('the offline row state is a class, not a :has() descendant scan', () => {
    const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(uncommented.includes(':has(.presence-dot.offline)'), false,
        'members.css must key the offline recede on the .is-offline row class');
    assert.match(css, /\.member-item\.is-offline \.member-name\s*\{[^}]*color:\s*var\(--text-muted\)\s*;/,
        'the muted offline name follows the same row class');
});

test('sibling presence indicators keep their forced-colors system-colour mapping', () => {
    const sibling = forcedColorsBlocks(css).find((block) => block.includes('.member-status.online'));
    assert.ok(sibling, 'sibling forced-colors block is still present');
    assert.equal(/background:\s*Highlight\s*;/.test(sibling), true, 'online');
    assert.equal(/background:\s*GrayText\s*;/.test(sibling), true, 'offline/invisible');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(sibling), true, 'system edge');
});
