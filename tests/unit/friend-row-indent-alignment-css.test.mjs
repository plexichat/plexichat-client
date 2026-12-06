/**
 * Friends sidebar: accented rows must align with plain rows.
 *
 * renderFriendsListNow() (src/js/friends/index.js) appends the "Personal Notes"
 * self row (.friend-item.self-item), incoming/outgoing request rows
 * (.friend-item.friend-request) and plain DM/friend rows (.friend-item) into
 * the SAME #channel-list. Those accented rows carried a 3px `border-left`.
 * With the global `box-sizing: border-box`, that border consumed the first 3px
 * of the row's content box, so the 40px avatar in an accented row sat 3px to
 * the right of every plain row's icon in the same rail.
 *
 * Paint the identical accent with a layout-neutral `inset` box-shadow instead:
 * the bar keeps its `var(--accent)` token and each row keeps its background
 * wash, but every row's content now starts at the same x. Scalar CSS-text
 * assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/friends.css', import.meta.url), 'utf8',
);
const INDEX_JS = fs.readFileSync(
    new URL('../../src/js/friends/index.js', import.meta.url), 'utf8',
);

/** Declaration body of the first exact `selector { ... }` rule (comments stripped). */
function ruleBody(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule in friends.css`);
    return m[2];
}

test('non-vacuity: accented and plain rows share one #channel-list', () => {
    assert.match(INDEX_JS, /getElementById\('channel-list'\)/, 'friend list host is #channel-list');
    assert.match(INDEX_JS, /appendChild\(selfItem\)/, 'self row joins the same list');
    assert.match(INDEX_JS, /createFriendRequestItem/, 'request rows join the same list');
    const base = ruleBody('.friend-item');
    assert.match(base, /display:\s*flex\s*;/, 'base row is a flex row');
    assert.match(base, /padding:\s*10px 12px\s*;/, 'base row padding preserved');
    assert.doesNotMatch(base, /border-left\s*:/, 'plain rows have no left border');
});

for (const selector of ['.friend-item.friend-request', '.self-item']) {
    test(`${selector} keeps its accent without indenting its content`, () => {
        const body = ruleBody(selector);
        assert.doesNotMatch(
            body,
            /border-left\s*:/,
            `${selector} must not use a layout-affecting left border`,
        );
        assert.match(
            body,
            /box-shadow:\s*inset 3px 0 0 var\(--accent\)\s*;/,
            `${selector} must paint the accent bar as a layout-neutral inset shadow`,
        );
    });
}

test('fix is token-backed and preserves each row background', () => {
    assert.match(
        ruleBody('.friend-item.friend-request'),
        /background:\s*var\(--bg-tertiary\)\s*;/,
        'request wash preserved',
    );
    assert.match(
        ruleBody('.self-item'),
        /background:\s*linear-gradient\(135deg, var\(--bg-tertiary\), var\(--bg-secondary\)\)\s*;/,
        'self wash preserved',
    );
    for (const selector of ['.friend-item.friend-request', '.self-item']) {
        assert.doesNotMatch(
            ruleBody(selector),
            /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
            `${selector} must not introduce a colour literal`,
        );
    }
});
