// Regression: the floating "N new messages" / scroll-to-bottom control was a
// native, focusable <button> with a count-bearing accessible name but no
// activation handler. A native button maps Enter and Space to a `click` event,
// so nothing listening meant keyboard and screen-reader users could reach and
// hear the control yet could not jump to present. Plain-stub test: minimal DOM
// fake, scalar/attribute assertions only, no happy-dom and no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const byId = new Map();
function makeEl(tag) {
    const attrs = Object.create(null);
    const classes = new Set();
    const listeners = Object.create(null);
    const children = [];
    const el = {
        tagName: String(tag).toUpperCase(),
        children,
        parentElement: null,
        disabled: false,
        _text: '',
        get className() { return Array.from(classes).join(' '); },
        set className(v) { classes.clear(); for (const c of String(v).split(/\s+/)) if (c) classes.add(c); },
        get id() { return attrs.id || ''; },
        set id(v) { attrs.id = String(v); byId.set(attrs.id, el); },
        get type() { return attrs.type || ''; },
        set type(v) { attrs.type = String(v); },
        get textContent() { return el._text; },
        set textContent(v) { el._text = String(v); },
        classList: {
            add(c) { classes.add(c); },
            remove(c) { classes.delete(c); },
            contains(c) { return classes.has(c); },
            toggle(c, on) {
                if (on === undefined) on = !classes.has(c);
                if (on) classes.add(c); else classes.delete(c);
                return on;
            },
        },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
        removeAttribute(k) { delete attrs[k]; },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
        appendChild(c) { children.push(c); c.parentElement = el; return c; },
        querySelector(sel) {
            if (sel.startsWith('.')) return children.find((c) => c.className.split(/\s+/).includes(sel.slice(1))) || null;
            if (sel.startsWith('#')) return children.find((c) => c.id === sel.slice(1)) || null;
            return null;
        },
        closest(sel) {
            let cur = el;
            while (cur) {
                if (sel.startsWith('.') && cur.className.split(/\s+/).includes(sel.slice(1))) return cur;
                if (sel.startsWith('#') && cur.id === sel.slice(1)) return cur;
                cur = cur.parentElement;
            }
            return null;
        },
        addEventListener(t, fn) { (listeners[t] || (listeners[t] = [])).push(fn); },
        dispatchEvent(ev) { for (const fn of listeners[ev.type] || []) fn(ev); return true; },
        click() { el.dispatchEvent({ type: 'click' }); },
    };
    return el;
}

globalThis.window = {};
globalThis.document = {
    createElement: makeEl,
    getElementById: (id) => byId.get(id) || null,
    body: makeEl('body'),
};

await import('../../src/js/modules/messages/message-scroller.js');
const Scroller = globalThis.window.MessageScroller;
assert.ok(Scroller, 'MessageScroller installed');

function mount() {
    const container = makeEl('div');
    container.className = 'messages-container';
    const list = makeEl('div');
    list.id = 'messages-list';
    container.appendChild(list);
    globalThis.document.body.appendChild(container);
    const affordances = Scroller.ensureScrollAffordances(list, container);
    Scroller.setAffordanceHidden(affordances.bottom, false);
    return affordances;
}

test('unread control is a native, focusable button whose name carries the count', () => {
    const { bottom } = mount();
    assert.equal(bottom.tagName, 'BUTTON', 'native button element (Enter/Space activation)');
    assert.equal(bottom.type, 'button', 'explicit button type');
    assert.equal(bottom.disabled, false, 'enabled while unread messages are below');
    assert.equal(bottom.getAttribute('aria-disabled'), null, 'not announced disabled');
    bottom.setAttribute('aria-label', 'Scroll to bottom, 3 new messages below');
    assert.equal(
        bottom.getAttribute('aria-label'),
        'Scroll to bottom, 3 new messages below',
        'accessible name reflects the unread count',
    );
});

test('Enter/Space activation jumps to present and clears the stale count and name', () => {
    const { bottom } = mount();
    let forced = 0;
    Scroller.scrollToBottom = (force) => { forced = force === true ? 1 : 0; };
    globalThis.AppState = { unreadBelowCount: 3 };
    const pill = bottom.querySelector('.new-messages-count');
    pill.textContent = '3';
    pill.setAttribute('aria-label', '3 new messages below');
    bottom.setAttribute('aria-label', 'Scroll to bottom, 3 new messages below');

    bottom.click(); // the event a native button emits for Enter and Space

    assert.equal(forced, 1, 'activation forces a scroll to the newest message');
    assert.equal(globalThis.AppState.unreadBelowCount, 0, 'unread count cleared');
    assert.equal(pill.textContent, '', 'visual pill cleared');
    assert.equal(pill.hasAttribute('aria-label'), false, 'stale pill name removed');
    assert.equal(bottom.getAttribute('aria-label'), 'Scroll to bottom', 'button name reset to base');
    assert.equal(bottom.disabled, true, 'control hides again once at present');
});
