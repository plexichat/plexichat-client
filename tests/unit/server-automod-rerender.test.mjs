import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Agent 39 F-4: the old servers.js monolith attached the AutoMod row change
// handlers *outside* the modal-creation guard, so every settings re-open
// stacked another listener and toggling one rule fired N duplicate PUTs that
// created duplicate rules. The modular server-automod.js re-renders the table
// via innerHTML and re-attaches handlers to the fresh nodes; these tests pin
// that property so the accumulation bug cannot come back.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

// renderAutomodRules escapes through these globals (provided by the app
// bundle in the browser).
window.escapeHtml = (value) =>
    String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
window.escapeAttribute = (value) => window.escapeHtml(value).replace(/"/g, '&quot;');

let getRulesCalls = 0;
globalThis.PlexiAPI = {
    async getServerAutomodRules() {
        getRulesCalls += 1;
        // Non-array result makes editAutomodRule bail out early, so the click
        // handler below only exercises the listener accounting, not the whole
        // editor population path.
        return {};
    },
};

const { renderAutomodRules } = await import(
    '../../src/js/modules/servers/parts/server-automod.js'
);

const RULES = [
    { id: '1', name: 'Slurs', rule_type: 'keyword', enabled: true },
    { id: '2', name: 'Raid', rule_type: 'message_spam', enabled: false },
];

function mountList() {
    document.body.innerHTML = '<div id="automod-rules-list"></div>';
    return document.getElementById('automod-rules-list');
}

function flush() {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('re-rendering the rules table replaces rows instead of accumulating them', () => {
    const list = mountList();

    renderAutomodRules('42', RULES);
    assert.equal(list.querySelectorAll('tr[data-rule-id]').length, 2);

    // Re-render with the same rules (e.g. settings re-opened).
    renderAutomodRules('42', RULES);

    assert.equal(
        list.querySelectorAll('tr[data-rule-id]').length,
        2,
        'a second render must not append duplicate rule rows',
    );
    assert.equal(list.querySelectorAll('.edit-rule-btn').length, 2);
    assert.equal(list.querySelectorAll('.delete-rule-btn').length, 2);
});

test('clicking an edit button invokes exactly one handler after repeated renders', async () => {
    const list = mountList();

    // Render the table three times to mimic re-opening the settings modal.
    renderAutomodRules('42', RULES);
    renderAutomodRules('42', RULES);
    renderAutomodRules('42', RULES);

    getRulesCalls = 0;
    const firstButton = list.querySelector('.edit-rule-btn');
    firstButton.click();
    await flush();

    assert.equal(
        getRulesCalls,
        1,
        'one click must invoke editAutomodRule exactly once (no stacked listeners)',
    );
});

test('nodes from a previous render are detached, not left live', () => {
    const list = mountList();

    renderAutomodRules('42', RULES);
    const staleButton = list.querySelector('.edit-rule-btn');

    renderAutomodRules('42', RULES);
    const freshButton = list.querySelector('.edit-rule-btn');

    assert.notEqual(staleButton, freshButton, 're-render must produce fresh nodes');
    assert.equal(staleButton.isConnected, false, 'stale buttons must be detached');
    assert.equal(freshButton.isConnected, true);
});
