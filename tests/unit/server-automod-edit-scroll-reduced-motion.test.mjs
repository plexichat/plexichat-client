// Reduced-motion regression: clicking "Edit" on an AutoMod rule calls
// editAutomodRule(), which ended with
// el.scrollIntoView({ behavior: 'smooth' }). A @media
// (prefers-reduced-motion: reduce) CSS rule cannot override the explicit JS
// scroll behavior option, so a reduced-motion user still got the animated
// scroll. The jump must fall back to an instant ('auto') scroll for those
// users, while normal-motion users keep the smooth scroll.

import test from 'node:test';
import assert from 'node:assert/strict';

const scrolls = [];
let reduceMotion = false;

globalThis.window = {
    matchMedia(query) {
        assert.equal(query, '(prefers-reduced-motion: reduce)');
        return { matches: reduceMotion };
    },
    showToast() {},
};

function makeEl() {
    return {
        value: '',
        textContent: '',
        checked: false,
        classList: { add() {}, remove() {}, toggle() {} },
        // editAutomodRule() resets the editor first, so the fake node must
        // support the attribute calls made by clearFieldError().
        getAttribute() { return ''; },
        setAttribute() {},
        removeAttribute() {},
        addEventListener() {},
        removeEventListener() {},
        scrollIntoView(options) { scrolls.push(options); },
    };
}

const editorSection = makeEl();

globalThis.document = {
    getElementById(id) {
        return id === 'automod-editor-section' ? editorSection : makeEl();
    },
    querySelectorAll() { return []; },
};

const rule = {
    id: 'r1',
    name: 'Test rule',
    rule_type: 'keyword',
    priority: 1,
    enabled: true,
    check_all: false,
    applied_roles: [],
    config: { keywords: [], case_sensitive: false, whole_word: false },
    actions: [],
};

globalThis.PlexiAPI = {
    getServerAutomodRules() { return Promise.resolve([rule]); },
};
globalThis.AppState = {};
globalThis.showElementLoading = () => {};

const { editAutomodRule } = await import(
    '../../src/js/modules/servers/parts/server-automod.js'
);

async function jump() {
    scrolls.length = 0;
    await editAutomodRule('s1', 'r1');
    assert.equal(scrolls.length, 1, 'editAutomodRule must issue exactly one scroll');
    return scrolls[0];
}

test('normal-motion users still get the smooth editor scroll', async () => {
    reduceMotion = false;
    const options = await jump();
    assert.equal(options.behavior, 'smooth');
});

test('reduced-motion users get an instant editor scroll instead', async () => {
    reduceMotion = true;
    const options = await jump();
    assert.equal(options.behavior, 'auto');
});
