import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Plain DOM stub: no happy-dom. Every element records assignments to
 * `textContent` so we can assert how often a live region is rewritten.
 */
class StubElement {
    constructor(tagName) {
        this.tagName = String(tagName).toUpperCase();
        this.children = [];
        this.attributes = new Map();
        this.dataset = {};
        this.listeners = new Map();
        this.className = '';
        this.title = '';
        this.disabled = false;
        this.writes = [];
        this._text = '';
        Object.defineProperty(this, 'textContent', {
            configurable: true,
            get() { return this._text; },
            set(value) {
                this._text = String(value);
                this.writes.push(this._text);
            },
        });
    }

    setAttribute(name, value) { this.attributes.set(String(name), String(value)); }
    getAttribute(name) { return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null; }
    removeAttribute(name) { this.attributes.delete(String(name)); }

    appendChild(node) { this.children.push(node); return node; }
    append(...nodes) { nodes.forEach((node) => this.children.push(node)); }
    removeChild(node) {
        const idx = this.children.indexOf(node);
        if (idx !== -1) this.children.splice(idx, 1);
        return node;
    }
    get firstChild() { return this.children[0] || null; }

    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }

    get classList() {
        const owner = this;
        return {
            toggle(name, force) {
                const names = new Set(String(owner.className).split(/\s+/).filter(Boolean));
                const on = force === undefined ? !names.has(name) : Boolean(force);
                if (on) names.add(name);
                else names.delete(name);
                owner.className = [...names].join(' ');
                return on;
            },
        };
    }

    querySelector(selector) {
        const wanted = String(selector).replace(/^\./, '');
        const walk = (node) => {
            for (const child of node.children) {
                if (String(child.className).split(/\s+/).includes(wanted)) return child;
                const found = walk(child);
                if (found) return found;
            }
            return null;
        };
        return walk(this);
    }

    focus() { this.focused = true; }
}

globalThis.document = { createElement: (tag) => new StubElement(tag) };

const { createPreviewControls } = await import('../../src/js/suite/apps/plexistash/preview-controls.js');

test('PlexiStash preview live readouts are not rewritten when their text is unchanged', () => {
    const controls = createPreviewControls({});
    const zoom = controls.element.querySelector('.plexistash-preview-zoom-readout');
    const nav = controls.element.querySelector('.plexistash-preview-nav-readout');

    assert.ok(zoom, 'zoom readout is mounted');
    assert.ok(nav, 'navigation readout is mounted');
    assert.equal(zoom.getAttribute('aria-live'), 'polite', 'zoom readout is a live region');
    assert.equal(nav.getAttribute('aria-live'), 'polite', 'navigation readout is a live region');

    // Discard the values painted at construction time; this test is about
    // repeat updates to the persistent nodes.
    zoom.writes.length = 0;
    nav.writes.length = 0;

    controls.setZoom(1.5);
    assert.deepEqual(zoom.writes, ['150%'], 'a changed zoom paints once');
    zoom.writes.length = 0;
    controls.setZoom(1.5);
    assert.deepEqual(zoom.writes, [], 'an unchanged zoom does not rewrite the live readout');
    controls.setZoom(2);
    assert.deepEqual(zoom.writes, ['200%'], 'a later change still paints');

    nav.writes.length = 0;
    controls.setNavigation(2, 5);
    assert.deepEqual(nav.writes, ['2 / 5'], 'a changed position paints once');
    nav.writes.length = 0;
    controls.setNavigation(2, 5);
    assert.deepEqual(nav.writes, [], 'an unchanged position does not rewrite the live readout');
    controls.setNavigation(3, 5);
    assert.deepEqual(nav.writes, ['3 / 5'], 'a later change still paints');
});
