/**
 * UX-175: scroll affordances are announced disabled (aria-disabled="true")
 * while hidden, but their activation handlers must fail closed. Plain stubs
 * only: scalar/attribute assertions, no happy-dom and no DOM deep-diff.
 */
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
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 0,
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
    container.scrollHeight = 1000;
    container.clientHeight = 100;
    const list = makeEl('div');
    list.id = 'messages-list';
    container.appendChild(list);
    globalThis.document.body.appendChild(container);
    const affordances = Scroller.ensureScrollAffordances(list, container);
    Scroller.setAffordanceHidden(affordances.bottom, false);
    Scroller.setAffordanceHidden(affordances.jump, false);
    return Object.assign({ container, list }, affordances);
}

test('announced-disabled scroll-to-bottom control ignores activation', () => {
    const { bottom } = mount();
    let forced = -1;
    Scroller.scrollToBottom = (flag) => { forced = flag === true ? 1 : 0; };
    globalThis.AppState = { unreadBelowCount: 5 };

    Scroller.setAffordanceHidden(bottom, true);
    assert.equal(bottom.disabled, true, 'natively disabled while hidden');
    assert.equal(bottom.getAttribute('aria-disabled'), 'true', 'announced disabled');

    // A synthesized activation reaches the node even when a real pointer
    // click would be blocked by the native disabled flag.
    bottom.disabled = false;
    bottom.click();
    assert.equal(forced, -1, 'announced-disabled control did not scroll');
    assert.equal(globalThis.AppState.unreadBelowCount, 5, 'unread count preserved');

    Scroller.setAffordanceHidden(bottom, false);
    assert.equal(bottom.getAttribute('aria-disabled'), null, 'no stale aria-disabled');
    bottom.click();
    assert.equal(forced, 1, 'enabled control still scrolls to present');
    assert.equal(globalThis.AppState.unreadBelowCount, 0, 'enabled activation clears count');
});

test('announced-disabled jump-to-unread control ignores activation', () => {
    const { jump, container, list } = mount();
    const divider = makeEl('div');
    divider.className = 'last-read-divider';
    divider.offsetTop = 200;
    list.appendChild(divider);
    globalThis.AppState = { currentChannel: { id: 'c1' }, messages: { c1: [{ id: 'm1' }] } };
    const acked = [];
    globalThis.PlexiAPI = {
        acknowledgeMessages(channelId, messageId) {
            acked.push(String(channelId) + ':' + String(messageId));
            return Promise.resolve();
        },
    };

    Scroller.setAffordanceHidden(jump, true);
    assert.equal(jump.getAttribute('aria-disabled'), 'true', 'announced disabled');
    jump.disabled = false;
    container.scrollTop = 0;
    jump.click();
    assert.equal(container.scrollTop, 0, 'announced-disabled control did not jump');
    assert.equal(acked.length, 0, 'announced-disabled control did not acknowledge');

    Scroller.setAffordanceHidden(jump, false);
    container.scrollTop = 0;
    jump.click();
    assert.equal(container.scrollTop, 150, 'enabled jump lands above the divider');
    assert.equal(acked.length, 1, 'enabled jump acknowledges the batch');
});
