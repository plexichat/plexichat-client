/**
 * Width-cap guard for the settings Passkeys row action group.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the device-actions cap (6bc07bed, `.device-actions` in
 * features/settings.css, itself following `.channel-topic-history-actions`
 * in features/channel-topic-history.css, `.application-actions` in
 * features/messages.css and `.bot-actions` / `.request-actions` in
 * features/servers.css): `.passkey-actions` carried the same shape in the
 * same file. Both passkey renderers (src/js/settings/security/passkeys.js
 * and src/js/modules/settings/settings-sessions.js) put Rename + Remove
 * nowrap `.btn` icon buttons in the group inside the `.passkey-item` flex
 * row, and the group had `flex-shrink: 0` with no internal wrap and no
 * width cap, so it was sized to its max-content. At row widths narrower
 * than that pair -- the settings main after the sidebar/padding at narrow
 * viewports, with the `min-width: 0` `.passkey-info` already shrunk away
 * -- the buttons painted past the passkey row instead of stacking inside
 * it. Cap the row group at the row width (invisible at wider widths,
 * where max-content is below the cap), let it wrap internally, and
 * `justify-content: flex-end` (a no-op at max-content) keeps each
 * internally wrapped button at the right edge the group occupies at
 * wider widths.
 *
 * The cap is scoped to `.passkey-item .passkey-actions`, not the shared
 * base class: settings.html reuses `.passkey-actions` for the
 * `#passkey-actions` footer holding the Add Passkey button, and that
 * block-level footer must keep its left-aligned placement (an unscoped
 * `justify-content: flex-end` would right-align it at every width).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/settings.css')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const passkeysJs = read('../../src/js/settings/security/passkeys.js');
const sessionsJs = read('../../src/js/modules/settings/settings-sessions.js');
const settingsHtml = read('../../src/settings.html');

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

test('passkey rows still emit their Rename and Remove actions in one group', () => {
    for (const [name, js] of [['security/passkeys.js', passkeysJs], ['settings-sessions.js', sessionsJs]]) {
        assert.match(js, /class="passkey-actions"/, `${name} emits the passkey action group`);
        assert.match(js, /btn btn-small btn-icon rename-passkey-btn/, `${name} emits the nowrap .btn rename button`);
        assert.match(js, /btn btn-small btn-icon btn-danger revoke-passkey-btn/, `${name} emits the nowrap .btn remove button`);
    }
});

test('the passkey info can shrink away so the actions are the overflow risk', () => {
    assert.match(
        ruleBody(css, '.passkey-item'),
        /display:\s*flex\s*;/,
    );
    assert.match(
        ruleBody(css, '.passkey-info'),
        /flex:\s*1\s*;/,
    );
    assert.match(
        ruleBody(css, '.passkey-info'),
        /min-width:\s*0\s*;/,
    );
});

test('narrower rows cap the row action group so its buttons wrap inside it', () => {
    const base = ruleBody(css, '.passkey-actions');
    assert.match(base, /display:\s*flex\s*;/);
    assert.match(base, /flex-shrink:\s*0\s*;/, 'the group keeps its non-shrinking base sizing');

    const rowActions = ruleBody(css, '.passkey-item .passkey-actions');
    assert.match(rowActions, /flex-wrap:\s*wrap\s*;/, 'the row action group wraps its buttons under the cap');
    assert.match(rowActions, /max-width:\s*100%\s*;/, 'the row action group can never exceed the row width');
    assert.match(rowActions, /justify-content:\s*flex-end\s*;/, 'internally wrapped buttons stay at the right edge');
});

test('the shared footer instance keeps its left-aligned placement', () => {
    assert.match(
        settingsHtml,
        /id="passkey-actions" class="passkey-actions"/,
        'settings.html reuses the class for the Add Passkey footer',
    );
    const base = ruleBody(css, '.passkey-actions');
    assert.doesNotMatch(
        base,
        /justify-content:\s*flex-end\s*;/,
        'the unscoped base class must not right-align the footer instance',
    );
});
