// Regression: the shared accessible tooltip (attachTooltip) is a
// position:fixed bubble placed once from the trigger's viewport rect at show
// time. Scrolling moves the trigger but not the bubble, so a hover/focus
// tooltip stayed pinned over unrelated content at stale coordinates until
// mouseleave/blur/Escape - and a wheel scroll does not fire mouseleave. The
// pending hover-delay timer had the same problem: scrolling during the delay
// still opened the bubble at the old spot. Scroll (capture, so nested
// scrollers count) now dismisses the bubble and cancels a pending show.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { attachTooltip } = await import('../../src/js/ui/tooltip.js');

const flush = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const attached = new Set();
function track(cleanup) { attached.add(cleanup); return cleanup; }

afterEach(() => {
    attached.forEach((cleanup) => cleanup());
    attached.clear();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function iconButton() {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

function scrollOn(target) {
    target.dispatchEvent(new window.Event('scroll'));
}

test('a visible tooltip is dismissed when the page scrolls', async () => {
    const button = iconButton();
    track(attachTooltip(button, 'Info'));
    button.dispatchEvent(new window.Event('focus'));
    await flush();
    const tooltip = document.querySelector('[role="tooltip"]');
    assert.equal(tooltip.hidden, false, 'shown on focus');

    scrollOn(document);
    assert.equal(tooltip.hidden, true, 'scroll dismisses the stale bubble');
});

test('scroll while the hover delay is pending cancels the pending show', async () => {
    const button = iconButton();
    track(attachTooltip(button, 'Info', { delay: 25 }));
    button.dispatchEvent(new window.Event('mouseenter'));

    scrollOn(document);
    await flush(50);
    assert.equal(document.querySelector('[role="tooltip"]').hidden, true,
        'no bubble opens at pre-scroll coordinates');
});

test('scroll inside a nested scroller dismisses through the capture listener', async () => {
    const scroller = document.createElement('div');
    document.body.appendChild(scroller);
    const button = document.createElement('button');
    scroller.appendChild(button);
    track(attachTooltip(button, 'Info'));
    button.dispatchEvent(new window.Event('mouseenter'));
    await flush();
    const tooltip = document.querySelector('[role="tooltip"]');
    assert.equal(tooltip.hidden, false);

    scrollOn(scroller);
    assert.equal(tooltip.hidden, true, 'nested scroller scroll is caught');
});

test('repeated scroll after dismissal is harmless', async () => {
    const button = iconButton();
    track(attachTooltip(button, 'Info'));
    button.dispatchEvent(new window.Event('focus'));
    await flush();
    const tooltip = document.querySelector('[role="tooltip"]');

    scrollOn(document);
    scrollOn(document);
    assert.equal(tooltip.hidden, true);
    assert.equal(document.querySelector('[role="tooltip"]') === tooltip, true, 'bubble is hidden, not rebuilt');
});
