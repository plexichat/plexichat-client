// Accessibility regression (WCAG 2.4.6 / 4.1.2): loadOnboardingPresets() in
// server-settings-data.js renders one preset card per onboarding preset, each
// with a button whose only text is "Apply". Sighted users read the button in
// the context of the card's <h4>, but assistive tech that flattens the page to
// a button list announces five identical "Apply" controls, so a screen-reader
// user cannot tell which preset a button applies. The sibling onboarding
// presets modal already names its buttons "Apply <preset> preset"; the
// settings grid now does the same.
//
// Behavioural assertions on the rendered buttons (scalar / attribute facts
// only) -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const applied = [];
globalThis.PlexiAPI = {
    applyOnboardingPreset: async (serverId, preset) => {
        applied.push({ serverId, preset });
        return {};
    },
};
win.PlexiAPI = globalThis.PlexiAPI;
win.showToast = () => {};
win.renderSpinner = () => '<span class="pcx-spinner"></span>';

const { loadOnboardingPresets } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

async function renderPresets() {
    document.getElementById('onboarding-presets-container')?.remove();
    const container = document.createElement('div');
    container.id = 'onboarding-presets-container';
    document.body.appendChild(container);
    await loadOnboardingPresets('server-1');
    return container;
}

/** The name assistive tech computes for a button: aria-label, else its text. */
function accessibleName(button) {
    const label = button.getAttribute('aria-label');
    return (label === null ? button.textContent : label).trim();
}

test('every preset Apply button carries a preset-specific accessible name', async () => {
    const container = await renderPresets();
    const buttons = [...container.querySelectorAll('.apply-preset-btn')];
    assert.equal(buttons.length, 5, 'one Apply button per preset card');

    const names = buttons.map(accessibleName);
    assert.equal(new Set(names).size, buttons.length,
        `Apply buttons must be distinguishable, got ${JSON.stringify(names)}`);
    for (const name of names) {
        assert.match(name, /^Apply .+ preset$/,
            `name states the action and its preset, got ${JSON.stringify(name)}`);
        assert.doesNotMatch(name, /\[object Object\]/,
            'a preset object must never leak into the name');
    }
});

test('each Apply name identifies the preset card it sits in', async () => {
    const container = await renderPresets();
    const cards = [...container.querySelectorAll('.feature-preset-card')];
    assert.equal(cards.length, 5);

    for (const card of cards) {
        const presetName = card.querySelector('h4')?.textContent.trim();
        assert.ok(presetName, 'card shows its preset name');
        const button = card.querySelector('.apply-preset-btn');
        assert.ok(button, `card ${presetName} has an Apply button`);
        assert.equal(accessibleName(button).includes(presetName), true,
            `button in the ${presetName} card names that preset`);
    }
});

test('the named button still applies its own preset', async () => {
    applied.length = 0;
    const container = await renderPresets();
    const button = container.querySelector('.apply-preset-btn');
    const presetId = button.dataset.presetId;

    button.click();
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(applied, [{ serverId: 'server-1', preset: presetId }],
        'the contextual name did not change which preset the button applies');
});
