// A11y regression: the form-level validation summary rendered each error as a
// plain-text <li>, so keyboard / screen-reader users could hear that a field
// failed but had no way to jump to the offending input. Each item must now be
// a link (href="#<field-id>") pointing at the control's stable id. Plain-stub
// node test: scalar / attribute assertions only, no happy-dom (see
// scripts/run-node-test.mjs for why deep diffs of DOM nodes are unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function makeEl(tag) {
    const el = {
        tag,
        children: [],
        attributes: Object.create(null),
        appendChild(child) { this.children.push(child); return child; },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attributes, name)
                ? this.attributes[name]
                : null;
        },
    };
    let text = '';
    Object.defineProperty(el, 'textContent', {
        get() { return text; },
        // DOM semantics: assigning textContent replaces all child nodes.
        set(value) { text = String(value); el.children.length = 0; },
    });
    return el;
}

globalThis.document = { createElement(tag) { return makeEl(tag); } };

const { renderFormSummary } = await import('../../src/js/ui/validated-fields.js');

function field(name, id, labelText) {
    return {
        id,
        name,
        element: {
            querySelector(selector) {
                return selector === 'label' ? { textContent: labelText } : null;
            },
        },
    };
}

test('every summary error is a link to its field id with the text preserved', () => {
    const summary = makeEl('div');
    renderFormSummary(summary, [
        field('name', 'pcx-vfield-input-1', 'Display name'),
        field('email', 'signup-email', 'Email'),
    ], {
        name: 'This field is required.',
        email: 'Enter a valid email',
    });

    const list = summary.children.find((child) => child.tag === 'ul');
    assert.ok(list, 'an error list is rendered');
    assert.equal(list.children.length, 2, 'one item per failing field');

    const [first, second] = list.children.map((item) => {
        assert.equal(item.tag, 'li', 'each error keeps its list item');
        assert.equal(item.children.length, 1, 'the item holds a single link');
        return item.children[0];
    });

    assert.equal(first.tag, 'a', 'the name error is an anchor');
    assert.equal(first.getAttribute('href'), '#pcx-vfield-input-1',
        'the link targets the name control id');
    assert.equal(first.textContent, 'Display name: This field is required.',
        'the visible error text is unchanged');
    assert.equal(second.tag, 'a', 'the email error is an anchor');
    assert.equal(second.getAttribute('href'), '#signup-email',
        'the link targets the email control id');
    assert.equal(second.textContent, 'Email: Enter a valid email',
        'the second visible error text is unchanged');
});

test('only failing fields get links and a clean pass clears them', () => {
    const summary = makeEl('div');
    const fields = [field('name', 'name-field', 'Name'), field('email', 'email-field', 'Email')];
    renderFormSummary(summary, fields, { email: 'Invalid email' });
    let items = summary.children.find((child) => child.tag === 'ul').children;
    assert.equal(items.length, 1, 'only failing fields are listed');
    assert.equal(items[0].children[0].getAttribute('href'), '#email-field');

    renderFormSummary(summary, fields, {});
    assert.equal(summary.children.length, 0, 'a clean pass empties the summary');
    assert.equal(summary.children.find((child) => child.tag === 'ul'), undefined,
        'no stale error links survive a clean pass');
});

test('summary links keep the danger ink via CSS', () => {
    const css = readFileSync(
        new URL('../../src/css/components/validated-fields.css', import.meta.url), 'utf8',
    );
    assert.equal(css.includes('.pcx-vform-summary li a {'), true,
        'summary links have a dedicated rule');
    const rule = css.slice(css.indexOf('.pcx-vform-summary li a {'));
    assert.equal(rule.slice(0, rule.indexOf('}')).includes('color: inherit;'), true,
        'the links inherit the summary colour instead of default link blue');
});
