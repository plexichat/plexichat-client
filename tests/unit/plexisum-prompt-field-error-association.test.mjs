// A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the PlexiSum workspace prompt
// showed a rejected value's reason in a role=alert node and focused the input,
// but never flagged the input aria-invalid and never linked it to the visible
// reason via aria-describedby. The sibling ui/prompt.js dialog already does
// both; this pins the same contract on the workspace's in-app prompt.
//
// Plain object stubs only -- no happy-dom, no DOM deep-diff. Assertions are
// scalar/attribute checks so they fail against the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./extensionless-imports.mjs', import.meta.url));

class StubElement {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.attributes = new Map();
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.textContent = '';
        this.value = '';
        this.type = '';
        this.className = '';
        this.placeholder = '';
        this.id = '';
        this.disabled = false;
        this.checked = false;
        this.listeners = new Map();
        this.classList = {
            add() {},
            remove() {},
            contains() { return false; },
            toggle() {},
        };
    }

    setAttribute(name, value) {
        const text = String(value);
        this.attributes.set(name, text);
        if (name === 'id') this.id = text;
    }

    getAttribute(name) {
        return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    hasAttribute(name) {
        return this.attributes.has(name);
    }

    removeAttribute(name) {
        this.attributes.delete(name);
        if (name === 'id') this.id = '';
    }

    appendChild(child) {
        child.parentNode = this;
        child.parentElement = this;
        this.children.push(child);
        return child;
    }

    append(...children) {
        children.forEach((child) => this.appendChild(child));
    }

    removeChild(child) {
        const index = this.children.indexOf(child);
        if (index >= 0) this.children.splice(index, 1);
        child.parentNode = null;
        child.parentElement = null;
        return child;
    }

    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        const index = list.indexOf(fn);
        if (index >= 0) list.splice(index, 1);
    }

    dispatchEvent(event) {
        event.target = this;
        for (const fn of [...(this.listeners.get(event.type) || [])]) fn(event);
        return true;
    }

    click() {
        this.dispatchEvent(new StubEvent('click'));
    }

    focus() {
        stubDocument.activeElement = this;
    }

    select() {}

    contains(node) {
        if (node === this) return true;
        return this.children.some((child) => child.contains(node));
    }

    querySelectorAll(selector) {
        const matches = [];
        const wanted = selector.replace(/^\./, '');
        const isClass = selector.startsWith('.');
        const isTag = /^[a-z]+$/i.test(selector);
        const walk = (node) => {
            for (const child of node.children) {
                const ok = isClass
                    ? child.className.split(/\s+/).includes(wanted)
                    : isTag
                        ? child.tagName.toLowerCase() === wanted.toLowerCase()
                        : child.id === wanted;
                if (ok) matches.push(child);
                walk(child);
            }
        };
        walk(this);
        return matches;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    get firstChild() {
        return this.children[0] || null;
    }
}

class StubEvent {
    constructor(type, options = {}) {
        this.type = type;
        this.key = options.key || '';
        this.bubbles = Boolean(options.bubbles);
        this.cancelable = Boolean(options.cancelable);
        this.defaultPrevented = false;
    }

    preventDefault() {
        this.defaultPrevented = true;
    }

    stopPropagation() {}
}

const body = new StubElement('body');
const stubDocument = {
    body,
    activeElement: null,
    createElement(tag) { return new StubElement(tag); },
    getElementById(id) {
        return body.querySelectorAll(`#${id}`)[0]
            || body.children.find((child) => child.id === id)
            || null;
    },
    contains(node) { return body.contains(node); },
    querySelector(selector) { return body.querySelector(selector); },
    querySelectorAll(selector) { return body.querySelectorAll(selector); },
    addEventListener() {},
    removeEventListener() {},
};
globalThis.document = stubDocument;
globalThis.window = { Event: StubEvent };

const { showPrompt } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels.js?prompt-field-error'
);

function openPrompt(validate) {
    const root = new StubElement('div');
    body.appendChild(root);
    const raw = showPrompt({ root }, { title: 'Rename sheet', validate });
    return {
        root,
        raw,
        input: root.querySelector('input'),
        error: root.querySelector('.plexisum-dialog-error'),
        confirm: root.querySelectorAll('button').find((b) => b.textContent === 'OK'),
    };
}

test('the prompt input references its inline error node', () => {
    const view = openPrompt(() => null);
    try {
        assert.ok(view.input, 'the prompt renders an input');
        assert.ok(view.error, 'the prompt renders an inline error node');
        const errorId = view.error.id;
        assert.ok(errorId, 'the error node has an id so it can be referenced');
        assert.equal(view.input.getAttribute('aria-describedby'), errorId,
            'aria-describedby must point at the visible error node');
        assert.equal(view.error.getAttribute('role'), 'alert', 'the error remains announced');
        assert.equal(view.input.hasAttribute('aria-invalid'), false,
            'a fresh prompt is not flagged invalid');
    } finally {
        view.raw.catch?.(() => {});
    }
});

test('a rejected value is flagged and focused; editing clears the flag', async () => {
    const view = openPrompt((value) => (value ? null : 'Name required'));
    try {
        view.confirm.click();

        assert.equal(view.error.textContent, 'Name required', 'the reason is shown inline');
        assert.equal(view.input.getAttribute('aria-invalid'), 'true',
            'the offending control must be flagged aria-invalid=true');
        assert.equal(stubDocument.activeElement, view.input,
            'focus must stay on the invalid field');

        view.input.value = 'Sheet 2';
        view.input.dispatchEvent(new StubEvent('input'));
        assert.equal(view.input.hasAttribute('aria-invalid'), false,
            'a correction removes aria-invalid');
        assert.equal(view.error.textContent, '', 'a correction clears the inline reason');

        view.confirm.click();
        assert.equal(await view.raw, 'Sheet 2', 'a corrected value is accepted');
    } catch (err) {
        view.raw.catch?.(() => {});
        throw err;
    }
});
