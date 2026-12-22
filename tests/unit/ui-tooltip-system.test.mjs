import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { attachTooltip, createTooltipManager, registerTooltip, detachTooltip, initTooltips } =
    await import('../../src/js/ui/tooltip.js');

const flush = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

function iconButton() {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

const attached = new Set();
function track(cleanup) { attached.add(cleanup); return cleanup; }

afterEach(() => {
    attached.forEach((cleanup) => cleanup());
    attached.clear();
    initTooltipsManager?.detachAll();
    resetDom();
});
let initTooltipsManager = null;

test('focus shows the tooltip, blur hides it, and ARIA links are set', async () => {
    resetDom();
    const button = iconButton();
    button.setAttribute('aria-describedby', 'existing-description');
    const cleanup = track(attachTooltip(button, 'Send message'));

    const tooltip = document.querySelector('[role="tooltip"]');
    assert.ok(tooltip, 'tooltip element created');
    assert.equal(tooltip.textContent, 'Send message');
    assert.equal(tooltip.hidden, true);
    const ids = button.getAttribute('aria-describedby').split(/\s+/);
    assert.ok(ids.includes('existing-description'));
    assert.ok(ids.includes(tooltip.id));

    button.dispatchEvent(new window.Event('focus'));
    await flush();
    assert.equal(tooltip.hidden, false, 'shown on keyboard focus');
    button.dispatchEvent(new window.Event('blur'));
    assert.equal(tooltip.hidden, true, 'hidden on blur');
});

test('an open tooltip is dismissed when its trigger leaves the DOM', async () => {
    resetDom();
    const button = iconButton();
    track(attachTooltip(button, 'Info'));

    button.dispatchEvent(new window.Event('focus'));
    await flush();
    const tooltip = document.querySelector('[role="tooltip"]');
    assert.equal(tooltip.hidden, false, 'shown before the trigger is removed');

    // Re-rendering lists and panels replace their rows wholesale; a bubble
    // pinned to a detached trigger would otherwise float over unrelated
    // content until a scroll or Escape.
    button.remove();
    await flush();
    assert.equal(tooltip.hidden, true, 'removing the trigger must hide the bubble');
});

test('icon-only buttons get an accessible name that cleanup removes', () => {
    resetDom();
    const button = iconButton();
    const cleanup = attachTooltip(button, 'Delete');
    assert.equal(button.getAttribute('aria-label'), 'Delete');

    cleanup();
    assert.equal(button.hasAttribute('aria-label'), false);
    assert.equal(button.hasAttribute('aria-describedby'), false);
    assert.equal(document.querySelector('[role="tooltip"]'), null);
});

test('hover with a delay is cancellable and Escape hides a visible tooltip', async () => {
    resetDom();
    const button = iconButton();
    track(attachTooltip(button, 'Info', { delay: 25 }));

    button.dispatchEvent(new window.Event('mouseenter'));
    button.dispatchEvent(new window.Event('mouseleave'));
    await flush(50);
    assert.equal(document.querySelector('[role="tooltip"]').hidden, true, 'pending timer was cleared');

    const instant = iconButton();
    track(attachTooltip(instant, 'Help'));
    instant.dispatchEvent(new window.Event('focus'));
    await flush();
    const tips = document.querySelectorAll('[role="tooltip"]');
    assert.equal(tips[1].hidden, false);
    instant.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(tips[1].hidden, true);
});

test('manager detaches one or all tooltips with their listeners', async () => {
    resetDom();
    const manager = createTooltipManager();
    const a = iconButton();
    const b = iconButton();
    manager.attach(a, 'A');
    manager.attach(b, 'B');
    assert.equal(manager.size, 2);

    assert.equal(manager.detach(a), true);
    assert.equal(manager.size, 1);
    assert.equal(a.hasAttribute('aria-describedby'), false);

    manager.detachAll();
    assert.equal(manager.size, 0);
    assert.equal(document.querySelectorAll('[role="tooltip"]').length, 0);
});

test('registerTooltip / detachTooltip and initTooltips scanning work', () => {
    resetDom();
    const button = iconButton();
    registerTooltip(button, 'Shared');
    assert.equal(button.getAttribute('aria-label'), 'Shared');
    detachTooltip(button);
    assert.equal(button.hasAttribute('aria-label'), false);

    const root = document.createElement('div');
    root.innerHTML = '<button data-tooltip="Open"></button><button data-tooltip="Close" data-tooltip-placement="bottom"></button>';
    document.body.appendChild(root);
    initTooltipsManager = initTooltips(root);
    assert.equal(document.querySelectorAll('[role="tooltip"]').length, 2);
    assert.ok(document.querySelector('.pcx-tooltip--bottom'));
});
