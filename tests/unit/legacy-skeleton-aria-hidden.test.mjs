// Decorative skeleton placeholders are painted into live regions: the boot
// channel shimmer lands in #channel-list (aria-live=polite), the member
// shimmer in #members-list (aria-live=polite) and the message shimmer in
// #messages-list (role=log, aria-live=polite). The rows carry no text, but an
// exposed placeholder still lets assistive tech treat the shimmer as content
// and compete with the single loading announcement the region's aria-busy
// state owns. Every skeleton root must therefore be aria-hidden (decorative).
// Scalar/attribute assertions only; no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    renderSkeletonChannels,
    renderSkeletonMessages,
    renderSkeletonMembers,
    renderSkeletonUserPanel,
} = await import('../../src/js/ui/skeleton.js');

/** Top-level elements of a rendered skeleton string. */
function rootNodes(html) {
    const host = document.createElement('div');
    host.innerHTML = html;
    return [...host.children];
}

function assertDecorative(nodes, count, label) {
    assert.equal(nodes.length, count, `${label} renders ${count} placeholder(s)`);
    for (const node of nodes) {
        assert.equal(
            node.getAttribute('aria-hidden'),
            'true',
            `${label} placeholders must be hidden from assistive tech`,
        );
        assert.equal(node.textContent.trim(), '', `${label} placeholders carry no text`);
    }
}

test('channel skeleton rows are decorative', () => {
    const rows = rootNodes(renderSkeletonChannels(5));
    assertDecorative(rows, 5, 'channel');
    assert.equal(rows[0].classList.contains('skeleton-channel-row'), true,
        'the geometry class is preserved');
});

test('message skeleton rows are decorative', () => {
    const rows = rootNodes(renderSkeletonMessages(8));
    assertDecorative(rows, 8, 'message');
    assert.equal(rows[0].classList.contains('skeleton-message-row'), true,
        'the geometry class is preserved');
});

test('member skeleton rows are decorative', () => {
    const rows = rootNodes(renderSkeletonMembers(8));
    assertDecorative(rows, 8, 'member');
    assert.equal(rows[0].classList.contains('skeleton-member-row'), true,
        'the geometry class is preserved');
});

test('user-panel skeleton is decorative', () => {
    const nodes = rootNodes(renderSkeletonUserPanel());
    assertDecorative(nodes, 1, 'user-panel');
    assert.equal(nodes[0].classList.contains('skeleton-user-panel'), true,
        'the panel class is preserved');
});
