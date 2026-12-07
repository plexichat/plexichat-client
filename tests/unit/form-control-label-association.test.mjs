/**
 * A11y regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): several visible form controls
 * in the static shell had no programmatic accessible name. The "Invite Link"
 * and edit-modal labels sat next to their inputs but were never associated,
 * and the message composer relied on its placeholder alone.
 *
 * Scalar/boolean source-attribute assertions only -- no DOM instantiation and
 * no deep diffs (see scripts/run-node-test.mjs for why that is unsafe here).
 * These fail on the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const SETTINGS = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

/** Source text of the first input/select/textarea carrying the given id. */
function controlTag(source, id) {
    const pattern = `<(input|select|textarea)\\b[^>]*\\bid="${id}"[^>]*>`;
    const match = source.match(new RegExp(pattern, 'i'));
    return match ? match[0] : '';
}

test('the Invite Link label names its readonly input via for/id', () => {
    const group = APP.match(
        /<label\b[^>]*>\s*Invite Link\s*<\/label>[\s\S]*?<input\b[^>]*\bid="invite-link"[^>]*>/i,
    );
    assert.ok(group, 'expected the Invite Link label and input in src/app.html');
    const label = group[0].match(/<label\b[^>]*>/i)[0];
    assert.match(label, /\bfor="invite-link"/,
        'the visible label must be associated with the readonly input');
    assert.ok(controlTag(APP, 'invite-link'), 'the input must keep its id');
});

test('the message composer has a real accessible name, not just a placeholder', () => {
    const tag = controlTag(APP, 'message-input');
    assert.ok(tag, 'expected #message-input in src/app.html');
    assert.match(tag, /\baria-label\s*=\s*"[^"]*\S[^"]*"/i,
        'the composer textarea must expose a non-empty aria-label');
    assert.match(tag, /\bplaceholder=/i, 'the placeholder may remain as a hint');
});

test('the edit-modal label names its input and keeps the id used by JS', () => {
    const group = SETTINGS.match(
        /<label\b[^>]*\bid="edit-label"[^>]*>\s*Value\s*<\/label>[\s\S]*?<input\b[^>]*\bid="edit-input"[^>]*>/i,
    );
    assert.ok(group, 'expected the edit-modal label and input in src/settings.html');
    const label = group[0].match(/<label\b[^>]*>/i)[0];
    assert.match(label, /\bfor="edit-input"/,
        'the visible "Value" label must be associated with #edit-input');
    assert.ok(controlTag(SETTINGS, 'edit-input'), 'the input must keep its id');
});


test('the Find/Replace dialog labels name their inputs via for/id', () => {
    const SRC = readFileSync(new URL('../../src/js/plexiscribe/dialogs.js', import.meta.url), 'utf8');
    const findLabel = SRC.match(/<label\b[^>]*>\s*Find:\s*<\/label>/i);
    const replaceLabel = SRC.match(/<label\b[^>]*>\s*Replace:\s*<\/label>/i);
    assert.ok(findLabel, 'expected the Find label in dialogs.js');
    assert.ok(replaceLabel, 'expected the Replace label in dialogs.js');
    assert.match(findLabel[0], /\bfor="plexiscribe-find-input"/,
        'the Find label must be associated with #plexiscribe-find-input');
    assert.match(replaceLabel[0], /\bfor="plexiscribe-replace-input"/,
        'the Replace label must be associated with #plexiscribe-replace-input');
});


test('the PlexiScribe insert-image, insert-link and table-properties labels name their inputs', () => {
    const SRC = readFileSync(new URL('../../src/js/plexiscribe/dialogs.js', import.meta.url), 'utf8');
    const pairs = [
        ['URL:', 'plexiscribe-image-url'],
        ['Caption:', 'plexiscribe-image-caption'],
        ['URL:', 'plexiscribe-link-url'],
        ['Text:', 'plexiscribe-link-text'],
        ['Table ID:', 'plexiscribe-table-id'],
        ['Rows:', 'plexiscribe-table-rows'],
        ['Cols:', 'plexiscribe-table-cols'],
        ['Border Width:', 'plexiscribe-table-border'],
        ['Cell Padding:', 'plexiscribe-table-padding'],
    ];
    for (const [text, id] of pairs) {
        const re = new RegExp('<label\\b([^>]*)>\\s*' + text + '\\s*</label>[\\s\\S]{0,240}?\\bid="' + id + '"', 'i');
        const match = SRC.match(re);
        assert.ok(match, `expected the "${text}" label adjacent to #${id}`);
        assert.ok(new RegExp('\\bfor="' + id + '"').test(match[1]),
            `the visible "${text}" label must be associated with #${id}`);
    }
});


test('the Push settings modal group headings are associated with their groups', () => {
    const SRC = readFileSync(new URL('../../src/js/features/push.js', import.meta.url), 'utf8');
    for (const [text, id] of [
        ['Browser Notifications', 'push-browser-notifications-label'],
        ['Registered Devices', 'push-registered-devices-label'],
    ]) {
        const labelRe = new RegExp(
            '<label\\b[^>]*\\bid="' + id + '"[^>]*>\\s*' + text + '\\s*<\\/label>', 'i'
        );
        assert.match(SRC, labelRe, `expected the visible "${text}" label to carry id="${id}"`);
        const groupRe = new RegExp(
            '<div\\b[^>]*\\brole="group"[^>]*\\baria-labelledby="' + id
                + '"[^>]*>[\\s\\S]{0,400}?<label\\b[^>]*\\bid="' + id + '"',
            'i'
        );
        assert.match(SRC, groupRe,
            `the "${text}" group must be named by its visible label via aria-labelledby`);
    }
});

test('the Forward dialog target label names its select via for/id', () => {
    const SRC = readFileSync(new URL('../../src/js/features/forward.js', import.meta.url), 'utf8');
    const group = SRC.match(
        /<label\b[^>]*>\s*Select Target Conversation\s*<\/label>[\s\S]{0,200}?<select\b[^>]*\bid="forward-target"[^>]*>/i,
    );
    assert.ok(group, 'expected the visible target label and select in forward.js');
    const label = group[0].match(/<label\b[^>]*>/i)[0];
    assert.match(label, /\bfor="forward-target"/,
        'the visible label must be associated with #forward-target');
    assert.ok(controlTag(SRC, 'forward-target'), 'the select must keep its id');
});
