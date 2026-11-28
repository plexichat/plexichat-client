// UX-46: gallery thumbnail strip a11y. Thumbnails must be real focusable
// controls with an accessible name ("Image 2 of 5"), an exposed selected
// state, a single roving Tab stop, and Arrow/Home/End navigation. Plain stubs
// only -- scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    thumbnailLabel,
    createThumbnailStrip,
    createPreviewControls,
} from '../../src/js/suite/apps/plexistash/preview-controls.js';

class StubElement {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.type = '';
        this.className = '';
        this.textContent = '';
        this.title = '';
        this.disabled = false;
        this.focused = false;
        this.dataset = Object.create(null);
        this.attrs = Object.create(null);
        this.children = [];
        this.listeners = Object.create(null);
        const self = this;
        this.classList = {
            add(c) {
                const parts = self.className ? self.className.split(/\s+/) : [];
                if (!parts.includes(c)) parts.push(c);
                self.className = parts.join(' ');
            },
            remove(c) {
                self.className = (self.className ? self.className.split(/\s+/) : [])
                    .filter((x) => x && x !== c).join(' ');
            },
            toggle(c, on) { if (on) self.classList.add(c); else self.classList.remove(c); },
            contains(c) { return (self.className ? self.className.split(/\s+/) : []).includes(c); },
        };
    }
    setAttribute(n, v) { this.attrs[n] = String(v); }
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
    removeAttribute(n) { delete this.attrs[n]; }
    appendChild(node) { this.children.push(node); return node; }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    querySelector(sel) {
        const cls = String(sel).replace(/^\./, '');
        for (const child of this.children) {
            if ((child.className || '').split(/\s+/).includes(cls)) return child;
            if (child.querySelector) {
                const found = child.querySelector(sel);
                if (found) return found;
            }
        }
        return null;
    }
    get firstChild() { return this.children[0] || null; }
    removeChild(node) {
        const i = this.children.indexOf(node);
        if (i >= 0) this.children.splice(i, 1);
        return node;
    }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatchEvent(event) {
        (this.listeners[event.type] || []).forEach((fn) => fn(event));
        return true;
    }
    focus() { this.focused = true; }
}

function withDoc(fn) {
    const prev = globalThis.document;
    globalThis.document = { createElement(tag) { return new StubElement(tag); } };
    try { return fn(); } finally {
        if (prev === undefined) delete globalThis.document;
        else globalThis.document = prev;
    }
}

function press(el, key) {
    let prevented = false;
    el.dispatchEvent({ type: 'keydown', key, preventDefault() { prevented = true; } });
    return prevented;
}

test('thumbnailLabel names position and total for assistive tech', () => {
    assert.equal(thumbnailLabel(2, 5), 'Image 2 of 5');
    assert.equal(thumbnailLabel(1, 1), 'Image 1 of 1');
    assert.equal(thumbnailLabel(5, 5), 'Image 5 of 5');
    assert.equal(thumbnailLabel(0, 5), '');
    assert.equal(thumbnailLabel(2, 0), '');
    assert.equal(thumbnailLabel(9, 5), '');
});

test('gallery strip exposes focusable, named thumbnails with one selected Tab stop', () => {
    withDoc(() => {
        const { element, buttons } = createThumbnailStrip({ total: 5, selected: 2 });
        assert.equal(element.getAttribute('role'), 'tablist');
        assert.equal(element.getAttribute('aria-label'), 'Image gallery');
        assert.equal(buttons.length, 5);
        buttons.forEach((btn, idx) => {
            assert.equal(btn.tagName, 'BUTTON');
            assert.equal(btn.type, 'button');
            assert.equal(btn.getAttribute('role'), 'tab');
            assert.equal(btn.getAttribute('aria-label'), `Image ${idx + 1} of 5`);
        });
        assert.equal(buttons[1].getAttribute('aria-selected'), 'true');
        assert.equal(buttons[0].getAttribute('aria-selected'), 'false');
        assert.equal(buttons[2].getAttribute('aria-selected'), 'false');
        assert.equal(buttons[1].getAttribute('tabindex'), '0');
        assert.equal(buttons[0].getAttribute('tabindex'), '-1');
        assert.equal(buttons[2].getAttribute('tabindex'), '-1');
        assert.equal(buttons.filter((b) => b.getAttribute('tabindex') === '0').length, 1);
    });
});

test('arrow, Home and End keys move focus and update selected state', () => {
    withDoc(() => {
        const picked = [];
        const { buttons } = createThumbnailStrip({
            total: 5,
            selected: 2,
            onSelect: (i) => picked.push(i),
        });
        assert.equal(press(buttons[1], 'ArrowRight'), true);
        assert.equal(buttons[2].getAttribute('aria-selected'), 'true');
        assert.equal(buttons[2].getAttribute('tabindex'), '0');
        assert.equal(buttons[1].getAttribute('aria-selected'), 'false');
        assert.equal(buttons[1].getAttribute('tabindex'), '-1');
        assert.equal(buttons[2].focused, true);
        assert.deepEqual(picked, [3]);

        assert.equal(press(buttons[2], 'ArrowLeft'), true);
        assert.equal(buttons[1].getAttribute('aria-selected'), 'true');
        assert.deepEqual(picked, [3, 2]);

        assert.equal(press(buttons[0], 'ArrowLeft'), true);
        assert.equal(buttons[4].getAttribute('aria-selected'), 'true');
        assert.deepEqual(picked, [3, 2, 5]);

        assert.equal(press(buttons[0], 'Home'), true);
        assert.equal(buttons[0].getAttribute('aria-selected'), 'true');
        assert.equal(press(buttons[4], 'End'), true);
        assert.equal(buttons[4].getAttribute('aria-selected'), 'true');
        assert.deepEqual(picked, [3, 2, 5, 1, 5]);

        assert.equal(press(buttons[0], 'PageDown'), false);
        assert.deepEqual(picked, [3, 2, 5, 1, 5]);
    });
});

test('preview controls expose the strip and keep it in sync with navigation', () => {
    withDoc(() => {
        const picked = [];
        const controls = createPreviewControls({ onSelect: (i) => picked.push(i) });
        assert.ok(controls.stripElement, 'strip element exposed outside the toolbar');
        controls.setNavigation(2, 5);
        const strip = controls.stripElement.firstChild;
        assert.equal(strip.getAttribute('role'), 'tablist');
        assert.equal(strip.children.length, 5);
        assert.equal(strip.children[1].getAttribute('aria-label'), 'Image 2 of 5');
        assert.equal(strip.children[1].getAttribute('aria-selected'), 'true');
        strip.children[3].dispatchEvent({ type: 'click' });
        assert.deepEqual(picked, [4]);
        assert.equal(strip.children[3].getAttribute('aria-selected'), 'true');
        assert.equal(strip.children[1].getAttribute('aria-selected'), 'false');

        controls.setNavigation(1, 0);
        assert.equal(controls.stripElement.firstChild, null, 'no strip for a single item');
    });
});
