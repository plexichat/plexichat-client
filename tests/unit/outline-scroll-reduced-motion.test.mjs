// Reduced-motion regression: PlexiScribe's document-map prev/next buttons call
// navigateOutline(), which jumps to the target heading with
// el.scrollIntoView({ behavior: "smooth" }). A @media
// (prefers-reduced-motion: reduce) CSS rule cannot override the JS scroll
// behavior option, so a reduced-motion user still got a long animated scroll.
// The jump must fall back to an instant ("auto") scroll for those users,
// while normal-motion users keep the smooth scroll.

import test from 'node:test';
import assert from 'node:assert/strict';

const scrolls = [];
let reduceMotion = false;

const target = {
    scrollIntoView(options) { scrolls.push(options); },
    focus() {},
};

const rows = [0, 1].map(() => ({
    classList: { toggle() {} },
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
}));

function makeEl(tag) {
    const el = {
        tag,
        id: '',
        className: '',
        textContent: '',
        type: '',
        tabIndex: 0,
        innerHTML: '',
        style: {},
        setAttribute() {},
        appendChild(child) { return child; },
        append() {},
        removeChild() {},
        addEventListener() {},
        querySelectorAll(selector) {
            return selector === '.plexiscribe-toc-row' ? rows : [];
        },
    };
    return el;
}

const headingNodes = [0, 1].map(() => ({
    id: '',
    setAttribute(name, value) { this[name] = value; },
}));
const editor = {
    innerHTML: '<h1>Intro</h1><h2>Next</h2>',
    querySelectorAll(selector) {
        assert.equal(selector, 'h1,h2,h3,h4,h5,h6');
        return headingNodes;
    },
    querySelector(selector) {
        assert.match(selector, /^\[id="(intro|next)"\]$/);
        return target;
    },
};

let renderedPanel = null;

globalThis.window = {
    matchMedia(query) {
        assert.equal(query, '(prefers-reduced-motion: reduce)');
        return { matches: reduceMotion };
    },
    getSelection() { return null; },
};
globalThis.document = {
    createElement(tag) {
        const el = makeEl(tag);
        // Capture the panel the way renderOutline() builds it.
        if (tag === 'div' && !renderedPanel) renderedPanel = el;
        return el;
    },
    querySelector(selector) {
        if (selector === '.plexiscribe-editor') return editor;
        return null; // no .plexiscribe-page-container -> falls back to body
    },
    getElementById(id) {
        assert.equal(id, 'plexiscribe-outline-panel');
        return renderedPanel;
    },
    body: { appendChild() {} },
};

const { renderOutline, navigateOutline } = await import('../../src/js/plexiscribe/outline.js');

// Populate the module-level heading list and wire the prev/next buttons.
renderOutline();

function jump() {
    scrolls.length = 0;
    // This is the exact handler bound to the "Next" ribbon button.
    navigateOutline(1);
    assert.equal(scrolls.length, 1, 'navigateOutline must issue exactly one scroll');
    return scrolls[0];
}

test('normal-motion users still get the smooth scroll', () => {
    reduceMotion = false;
    const options = jump();
    assert.equal(options.behavior, 'smooth');
    assert.equal(options.block, 'start');
});

test('reduced-motion users get an instant scroll instead', () => {
    reduceMotion = true;
    const options = jump();
    assert.equal(options.behavior, 'auto');
    assert.equal(options.block, 'start');
});
