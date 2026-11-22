/**
 * Empty-state vertical centering regression.
 *
 * `.pcx-empty-state` (and its shared `.pcx-error-state` sibling) declare
 * `justify-content: center` on a column flex container, but without any height
 * floor the box is only ever as tall as its content plus padding, so that
 * centering is a no-op. In the real host (`#channel-list`, a height-definite
 * `flex: 1` pane) the empty state sat pinned to the top instead of centered.
 * Giving the state container `min-height: 100%` lets the existing
 * `justify-content: center` actually center the icon/title/message vertically.
 *
 * Static CSS contract assertion only — no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/states.css', import.meta.url), 'utf8');

/** Return the declaration body of the shared `.pcx-empty-state, ...` rule. */
function stateRuleBody() {
    const anchor = '.pcx-empty-state,';
    const at = css.indexOf(anchor);
    assert.notEqual(at, -1, `${anchor} rule not found in states.css`);
    const open = css.indexOf('{', at);
    assert.notEqual(open, -1, `no block opening after ${anchor}`);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block after ${anchor}`);
}

test('state container keeps its column-centering intent', () => {
    const body = stateRuleBody();
    assert.match(body, /display:\s*flex\s*;/);
    assert.match(body, /flex-direction:\s*column\s*;/);
    assert.match(body, /justify-content:\s*center\s*;/);
});

test('state container has a height floor so justify-content:center is observable', () => {
    const body = stateRuleBody();
    assert.match(
        body,
        /min-height:\s*100%\s*;/,
        'state container needs min-height: 100% for vertical centering to take effect',
    );
});

test('the height floor uses a percentage, not a new hard-coded magic value', () => {
    const body = stateRuleBody();
    assert.match(body, /min-height:\s*100%\s*;/);
    assert.doesNotMatch(
        body,
        /min-height:\s*(?:\d+px|[\d.]+rem|[\d.]+em)\s*;/i,
        'height floor must stay relative (100%) rather than introduce a magic value',
    );
});
