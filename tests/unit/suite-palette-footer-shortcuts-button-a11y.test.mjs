/**
 * Accessibility regression (WCAG 2.1.1 / 4.1.2): the PlexiSuite palette
 * footer listed only bare key hints (Up/Down navigate, Enter run), leaving the
 * `?` cheatsheet reachable there only by key. The footer now carries a labelled
 * button whose accessible name states the action.
 *
 * Plain DOM stubs + scalar/attribute assertions only: no happy-dom, no DOM
 * deep-diff, no OOM-prone comparison.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCommandPalette } from '../../src/js/suite/shared/command-palette.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    return {
        tagName: String(tag).toUpperCase(),
        type: '',
        className: '',
        textContent: '',
        children: [],
        listeners,
        classList: {
            items: new Set(),
            add(...names) { names.forEach((n) => this.items.add(n)); },
            remove(...names) { names.forEach((n) => this.items.delete(n)); },
            contains(name) { return this.items.has(name); },
        },
        setAttribute(name, value) { attrs.set(name, String(value)); },
        getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
        removeAttribute(name) { attrs.delete(name); },
        append(...nodes) { this.children.push(...nodes); },
        appendChild(node) { this.children.push(node); return node; },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        fire(type, event = {}) {
            for (const fn of listeners.get(type) || []) fn(event);
        },
        focus() {},
        contains() { return false; },
        closest() { return null; },
    };
}

function build() {
    let shown = 0;
    const doc = { createElement: makeEl, addEventListener() {}, activeElement: null };
    const root = makeEl('div');
    createCommandPalette({
        root,
        doc,
        commands: () => [],
        onShowShortcuts: () => { shown += 1; },
    });
    return { footer: root.children[2], shown: () => shown };
}

function trigger(footer) {
    const button = footer.children.find((node) => node.tagName === 'BUTTON');
    assert.ok(button, 'the palette footer must contain a button trigger');
    return button;
}

test('palette footer trigger is labelled for the action, not a bare key', () => {
    const button = trigger(build().footer);
    assert.equal(button.type, 'button');
    assert.equal(button.className, 'suite-palette-help-button');
    const name = button.getAttribute('aria-label');
    assert.equal(name, 'Show keyboard shortcuts');
    assert.match(name, /show keyboard shortcuts/i,
        'the accessible name must describe the action');
    assert.notEqual(name, '?');
    assert.notEqual(name, 'Help');
    assert.equal(button.getAttribute('aria-keyshortcuts'), 'Shift+Slash');
    assert.ok(/\S/.test(button.textContent), 'the trigger also has visible text');
});

test('activating the footer trigger opens the shortcut help', () => {
    const { footer, shown } = build();
    const button = trigger(footer);
    assert.equal(shown(), 0);
    button.fire('click');
    assert.equal(shown(), 1, 'one click routes once to the help overlay');
});

test('the shell connects the footer trigger to the shortcut overlay', () => {
    const shell = fs.readFileSync(path.resolve(here, '../../src/js/suite/shell.js'), 'utf8');
    const start = shell.indexOf('function wireCommandPalette()');
    assert.ok(start >= 0, 'wireCommandPalette exists');
    const body = shell.slice(start, shell.indexOf('\n}', start));
    assert.match(body, /onShowShortcuts\s*:/, 'the palette receives the trigger callback');
    assert.match(body, /shortcutOverlay\?\.open\(\)/, 'the callback opens the `?` help');
});
