// WCAG 4.1.2 regression: the responsive suite-rail toggle mirrored its state
// into aria-expanded/aria-label but stayed silent to a screen reader. One polite
// message now travels through the shell's single live region, deduped so
// repaints and repeated frames cannot flood it.
// Plain stubs + scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createRailCollapseAnnouncer,
    RAIL_COLLAPSE_MESSAGE,
} from '../../src/js/suite/shared/rail-collapse-announcer.js';
import { createRailToggle } from '../../src/js/suite/shared/responsive-rail.js';

test('announcer emits one message per real state change and dedupes the rest', () => {
    const written = [];
    const announcer = createRailCollapseAnnouncer((message) => written.push(message));

    assert.equal(announcer.noteState(true), false, 'initial collapsed state is a baseline');
    assert.equal(written.length, 0, 'startup is silent');

    assert.equal(announcer.noteState(false), true, 'expanding is a change');
    assert.equal(written.length, 1);
    assert.equal(written[0], RAIL_COLLAPSE_MESSAGE.expanded);

    assert.equal(announcer.noteState(false), false, 'repeated frame writes nothing');
    assert.equal(written.length, 1, 'no flood on repeated state');

    assert.equal(announcer.noteState(true), true, 'collapsing is a change');
    assert.equal(written.length, 2);
    assert.equal(written[1], RAIL_COLLAPSE_MESSAGE.collapsed);
});

function makeFrame() {
    const classes = new Set();
    return {
        classList: {
            toggle(name, on) {
                if (on) classes.add(name); else classes.delete(name);
                return Boolean(on);
            },
            contains(name) { return classes.has(name); },
        },
        querySelector() { return { id: 'suite-rail-nav' }; },
    };
}

function makeToggle() {
    const attrs = Object.create(null);
    const listeners = Object.create(null);
    return {
        setAttribute(name, value) { attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            if (!listeners[type]) return;
            listeners[type] = listeners[type].filter((candidate) => candidate !== fn);
        },
        click() { (listeners.click || []).forEach((fn) => fn({})); },
    };
}

function makeStorage() {
    let value = null;
    return { getItem() { return value; }, setItem(key, next) { value = String(next); } };
}

test('rail toggle announces through the injected sink without flooding it', () => {
    const frame = makeFrame();
    const toggle = makeToggle();
    const written = [];
    const rail = createRailToggle({
        frame,
        toggle,
        media: null,
        storage: makeStorage(),
        announce: (message) => written.push(message),
    });

    assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'starts expanded');
    assert.equal(written.length, 0, 'initial sync is not announced');

    rail.toggle();
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'collapsed state exposed');
    assert.equal(toggle.getAttribute('aria-label'), 'Show app rail', 'name still tracks state');
    assert.equal(written.length, 1);
    assert.equal(written[0], RAIL_COLLAPSE_MESSAGE.collapsed);

    rail.sync();
    assert.equal(written.length, 1, 'repaint does not re-announce');

    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'real click expands');
    assert.equal(written.length, 2);
    assert.equal(written[1], RAIL_COLLAPSE_MESSAGE.expanded);

    rail.toggle();
    assert.equal(written.length, 3);
    assert.equal(written[2], RAIL_COLLAPSE_MESSAGE.collapsed);

    rail.destroy();
});
