/**
 * Width-cap guard for the channel topic history action group.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the merge-prompt cap (2500162b,
 * `.plexisuite-merge-prompt-actions` in suite/launcher.css, itself
 * following `.application-actions` in features/messages.css and
 * `.bot-actions` / `.request-actions` in features/servers.css):
 * `.channel-topic-history-actions` in
 * features/channel-topic-history.css carried the same shape.
 * renderEntry() puts Copy + Restore nowrap `.btn` buttons in the
 * group, which had `flex-shrink: 0` with no internal wrap and no
 * width cap, so it was sized to its max-content. At row widths
 * narrower than that pair -- the 90%-wide dialog at a 320px
 * viewport, after the 32px icon, the gaps and the row padding, with
 * the `min-width: 0` body already shrunk away -- the buttons painted
 * past the entry card instead of stacking inside it. Cap the group
 * at the row width (invisible at wider widths, where max-content is
 * below the cap), let it wrap internally, and `justify-content:
 * flex-end` (a no-op at max-content) keeps each internally wrapped
 * button at the right edge the group occupies at wider widths.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/channel-topic-history.css')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/channel-topic-history.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

test('topic history entries still emit their Copy and Restore actions in one group', () => {
    assert.match(js, /channel-topic-history-actions/);
    for (const label of ['Copy', 'Restore']) {
        assert.ok(js.includes(`'${label}'`), `topic history still emits the ${label} button`);
    }
    assert.match(js, /btn btn-small btn-secondary/, 'action buttons keep the nowrap .btn styling');
});

test('the entry body can shrink away so the actions are the overflow risk', () => {
    assert.match(
        ruleBody('#channel-topic-history-list .feature-item-content'),
        /flex:\s*1\s*;/,
    );
    assert.match(
        ruleBody('#channel-topic-history-list .feature-item-content'),
        /min-width:\s*0\s*;/,
    );
    assert.match(
        ruleBody('#channel-topic-history-list .feature-list-item'),
        /display:\s*flex\s*;/,
    );
});

test('narrower rows cap the actions group so its buttons wrap inside it', () => {
    const actions = ruleBody('.channel-topic-history-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-shrink:\s*0\s*;/, 'the group keeps its non-shrinking base sizing');
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action group wraps its buttons under the cap');
    assert.match(actions, /max-width:\s*100%\s*;/, 'the action group can never exceed the row width');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'internally wrapped buttons stay at the right edge');
});
