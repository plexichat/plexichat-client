/**
 * Width-cap guard for the settings Known Devices action group.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the channel-topic-history cap (d6d7def5,
 * `.channel-topic-history-actions` in features/channel-topic-history.css,
 * itself following `.application-actions` in features/messages.css and
 * `.bot-actions` / `.request-actions` in features/servers.css):
 * `.device-actions` in features/settings.css carried the same shape.
 * The device renderer (src/js/settings/sessions/devices.js) puts
 * Rename + Forget nowrap `.btn` buttons in the group, which had
 * `flex-shrink: 0` with no internal wrap and no width cap, so it was
 * sized to its max-content. At row widths narrower than that pair --
 * the settings main at a 320px viewport, after the sidebar and
 * padding, with the `min-width: 0` `.session-info` already shrunk
 * away -- the buttons painted past the session card instead of
 * stacking inside it. Cap the group at the row width (invisible at
 * wider widths, where max-content is below the cap), let it wrap
 * internally, and `justify-content: flex-end` (a no-op at
 * max-content) keeps each internally wrapped button at the right edge
 * the group occupies at wider widths.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/settings.css')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const cardsCss = read('../../src/css/components/cards.css')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/settings/sessions/devices.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(open + 1, close);
}

test('device rows still emit their Rename and Forget actions in one group', () => {
    assert.match(js, /class="device-actions"/);
    for (const label of ['Rename', 'Forget']) {
        assert.ok(js.includes(`>${label}</button>`), `device rows still emit the ${label} button`);
    }
    assert.match(js, /btn btn-small rename-device-btn/, 'action buttons keep the nowrap .btn styling');
    assert.match(js, /btn btn-small btn-danger revoke-device-btn/, 'action buttons keep the nowrap .btn styling');
});

test('the session info can shrink away so the actions are the overflow risk', () => {
    assert.match(
        ruleBody(cardsCss, '.session-info'),
        /flex:\s*1\s*;/,
    );
    assert.match(
        ruleBody(cardsCss, '.session-info'),
        /min-width:\s*0\s*;/,
    );
    assert.match(
        ruleBody(cardsCss, '.session-item'),
        /display:\s*flex\s*;/,
    );
});

test('narrower rows cap the actions group so its buttons wrap inside it', () => {
    const actions = ruleBody(css, '.device-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-shrink:\s*0\s*;/, 'the group keeps its non-shrinking base sizing');
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action group wraps its buttons under the cap');
    assert.match(actions, /max-width:\s*100%\s*;/, 'the action group can never exceed the row width');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'internally wrapped buttons stay at the right edge');
});
