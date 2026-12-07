/**
 * Friends sidebar: the active "Personal Notes" self row needs a CSS cue.
 *
 * `renderFriendsListNow()` (src/js/friends/index.js) appends the self row built
 * by `createSelfItem()` — a `.friend-item.self-item` — and, when
 * `AppState.currentChannel?.channel_type === 'notes'`, marks it with
 * `selfItem.classList.add('active')`. That selected state had no rule anywhere
 * in the committed cascade: `.channel-item.active` does not match (the row is a
 * `.friend-item`, not a `.channel-item`) and there is no bare `.active` rule, so
 * the active row was visually indistinguishable from an inactive one.
 * friends.css now styles `.friend-item.self-item.active` with token-backed
 * selected ink and a bold friend name (a non-colour cue), plus a forced-colors
 * redraw. Tests inspect the stylesheet and JS as text only — scalar/boolean and
 * attribute assertions; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/friends.css', import.meta.url), 'utf8',
);
const INDEX_JS = readFileSync(
    new URL('../../src/js/friends/index.js', import.meta.url), 'utf8',
);

const ACTIVE = '.friend-item.self-item.active';

/** Comments-stripped stylesheet text. */
function plainCss() {
    return CSS.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Declaration body of the first exact `selector { ... }` rule. */
function ruleBody(selector, source = plainCss()) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule in friends.css`);
    return m[2];
}

/** Body of the forced-colors media block that covers `sel`. */
function forcedColorsBlockFor(sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = CSS.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = CSS.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < CSS.length; i += 1) {
            if (CSS[i] === '{') depth += 1;
            else if (CSS[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = CSS.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('non-vacuity: app JS emits the active state on the self row', () => {
    assert.match(INDEX_JS, /createSelfItem\(\)/, 'the self row is built here');
    assert.match(INDEX_JS, /appendChild\(selfItem\)/, 'self row joins #channel-list');
    assert.match(INDEX_JS, /channel_type === 'notes'/, 'gated on the notes channel');
    assert.match(INDEX_JS, /selfItem\.classList\.add\('active'\)/, 'the .active state class is emitted');
});

test('active self row has a token-backed selected treatment', () => {
    const active = ruleBody(ACTIVE);
    assert.match(
        active,
        /background:\s*var\(--surface-selected\)\s*;/,
        'selected wash uses the existing surface-selected token',
    );
    assert.match(
        active,
        /color:\s*var\(--text-primary\)\s*;/,
        'selected ink uses the existing text-primary token',
    );
    assert.doesNotMatch(
        active,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(|hsl\(/i,
        'the normal-theme rule must not introduce a colour literal',
    );
});

test('non-colour cue: the active row bolds the friend name', () => {
    const name = ruleBody(`${ACTIVE} .friend-name`);
    assert.match(
        name,
        /font-weight:\s*var\(--weight-bold\)\s*;/,
        'WCAG 1.4.1: selection survives greyscale via a bold name',
    );
});

test('base self row keeps its layout-neutral accent bar', () => {
    const base = ruleBody('.self-item');
    assert.doesNotMatch(base, /border-left\s*:/,
        'no layout-affecting left border');
    assert.match(
        base,
        /box-shadow:\s*inset 3px 0 0 var\(--accent\)\s*;/,
        'layout-neutral inset accent bar preserved',
    );
});

test('forced-colors redraws the active row with system colours and an edge', () => {
    const block = forcedColorsBlockFor(ACTIVE);
    assert.equal(block.includes(ACTIVE), true,
        `${ACTIVE} is covered by a forced-colors rule`);
    assert.match(block, /background:\s*Highlight\s*;/,
        'Highlight gives a distinguishable system-colour fill');
    assert.match(block, /color:\s*HighlightText\s*;/,
        'text stays legible on the Highlight fill');
    assert.match(block, /outline:\s*2px\s+solid\s+HighlightText\s*;/,
        'a system-colour edge keeps the selection visible on Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors');
});
