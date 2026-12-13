/**
 * UX regression: clicking "Edit" on an AutoMod rule populated the editor on
 * top of whatever the previous rule left behind. A failed save had flagged
 * #automod-rule-priority (aria-invalid + inline reason); assigning the next
 * rule's priority programmatically does not fire the input/change event that
 * clears that state, so the editor showed a valid value still marked invalid.
 * Hidden type-specific fields (e.g. keywords after editing a regex rule) also
 * survived and resurfaced when the user changed the rule type.
 * editAutomodRule() must start from the editor defaults before populating.
 *
 * Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
win.showToast = () => {};

if (typeof win.matchMedia !== 'function') {
    win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
}

globalThis.PlexiAPI = {
    async getServerAutomodRules() {
        return [{
            id: 'rule-b',
            name: 'Raid guard',
            rule_type: 'keyword',
            priority: 10,
            enabled: true,
            check_all: false,
            applied_roles: [],
            config: { keywords: ['raid'], case_sensitive: false, whole_word: true },
            actions: [],
        }];
    },
};

const { editAutomodRule } = await import(
    '../../src/js/modules/servers/parts/server-automod.js'
);
const { flagFieldError } = await import(
    '../../src/js/app/form-field-errors.js'
);

document.body.innerHTML = `
    <div id="automod-editor-section" class="hidden"></div>
    <h3 id="automod-editor-title">Create Rule</h3>
    <input type="text" id="automod-rule-name">
    <select id="automod-rule-type"><option value="keyword">keyword</option></select>
    <input type="number" id="automod-rule-priority" value="0">
    <div id="automod-priority-error" class="error-message"></div>
    <input type="checkbox" id="automod-rule-enabled">
    <input type="checkbox" id="automod-rule-check-all">
    <select id="automod-rule-severity"><option value="medium">medium</option></select>
    <textarea id="automod-keywords"></textarea>
    <textarea id="automod-regex"></textarea>
    <input type="checkbox" id="automod-keyword-case">
    <input type="checkbox" id="automod-keyword-whole">
    <input type="checkbox" id="automod-regex-case">
    <input type="checkbox" id="automod-regex-multiline">
    <div id="automod-timeout-config" class="hidden"></div>
    <input type="number" id="automod-timeout-duration">
    <input type="text" id="automod-timeout-reason">
`;

document.getElementById('automod-editor-section').scrollIntoView = () => {};

test('editing a rule starts from editor defaults instead of the previous rule state', async () => {
    const priority = document.getElementById('automod-rule-priority');
    const error = document.getElementById('automod-priority-error');
    const keywords = document.getElementById('automod-keywords');
    const regex = document.getElementById('automod-regex');

    // Leftovers from a previous edit and a failed save.
    regex.value = 'stale-pattern-from-previous-rule';
    keywords.value = 'stale-keyword';
    flagFieldError(
        'automod-rule-priority',
        'automod-priority-error',
        'Priority must be a whole number between 0 and 100.',
    );
    assert.equal(
        priority.getAttribute('aria-invalid'),
        'true',
        'precondition: the priority field is flagged invalid',
    );

    await editAutomodRule('srv1', 'rule-b');

    assert.equal(priority.value, '10', 'the edited rule value is populated');
    assert.equal(error.textContent, '', 'the stale inline reason is cleared');
    assert.equal(
        priority.hasAttribute('aria-invalid'),
        false,
        'the stale invalid flag is cleared',
    );
    assert.equal(regex.value, '', 'hidden fields from the previous rule are reset');
    assert.equal(keywords.value, 'raid', 'fields for the edited rule are populated');
});
