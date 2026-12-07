// A11y regression: the Channel Settings panel rendered two <select> controls
// with only a heading and hint (no <label for>/aria-label/aria-labelledby), and
// the AutoMod "Applied Roles" / "Actions" checkbox sets sat in unlabelled
// containers. Every grouped control now exposes a programmatic name.
// Scalar/attribute source assertions only; no DOM deep-diff (see
// scripts/run-node-test.mjs for why deep diffs are unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
    'utf8',
);

/** Source text of the first <select> carrying the given id. */
function selectTag(id) {
    const m = SRC.match(new RegExp(`<select\\b[^>]*\\bid="${id}"[^>]*>`, 'i'));
    assert.ok(m, `expected <select id="${id}"> in the server settings markup`);
    return m[0];
}

for (const id of ['default-channel-select', 'system-channel-select']) {
    test(`#${id} has an associated visible label, not just a heading`, () => {
        const tag = selectTag(id);
        assert.match(tag, /\bid="/, 'the control keeps its stable id for JS wiring');
        const labelRe = new RegExp(
            `<label\\b[^>]*\\bfor="${id}"[^>]*>\\s*[^<\\s][^<]*\\s*<\\/label\\s*>`,
            'i',
        );
        assert.match(SRC, labelRe, `a visible <label for="${id}"> names the select`);
    });
}

test('the two channel-setting selects have distinct label text', () => {
    const labels = ['default-channel-select', 'system-channel-select'].map((id) => {
        const m = SRC.match(
            new RegExp(`<label\\b[^>]*\\bfor="${id}"[^>]*>([\\s\\S]*?)<\\/label\\s*>`, 'i'),
        );
        assert.ok(m, `label for ${id} exists`);
        return m[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    });
    assert.ok(labels.every((text) => text.length > 0), 'both labels carry visible text');
    assert.notEqual(labels[0], labels[1], 'repeated control groups have distinct labels');
});

for (const [labelId, labelText, groupId, groupClass] of [
    ['automod-applied-roles-label', 'Applied Roles', 'automod-applied-roles-list', 'role-selector-list'],
    ['automod-actions-label', 'Actions', null, 'checkbox-group'],
]) {
    test(`AutoMod "${labelText}" checkbox set is a labelled group`, () => {
        const labelRe = new RegExp(`<label\\b[^>]*\\bid="${labelId}"[^>]*>\\s*${labelText}\\s*<\\/label\\s*>`, 'i');
        assert.match(SRC, labelRe, `visible label id="${labelId}" carries "${labelText}"`);
        const groupRe = groupId
            ? new RegExp(`<div\\b[^>]*\\bid="${groupId}"[^>]*role="group"[^>]*aria-labelledby="${labelId}"[^>]*>`, 'i')
            : new RegExp(`<div\\b[^>]*class="${groupClass}"[^>]*role="group"[^>]*aria-labelledby="${labelId}"[^>]*>`, 'i');
        assert.match(SRC, groupRe, `the ${labelText} checkbox container exposes role="group" and names its label`);
    });
}

test('AutoMod group label ids are unique and resolvable', () => {
    for (const id of ['automod-applied-roles-label', 'automod-actions-label']) {
        assert.equal((SRC.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `${id} is unique`);
    }
});
