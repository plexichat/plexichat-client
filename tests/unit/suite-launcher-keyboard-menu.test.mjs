import test from 'node:test';
import assert from 'node:assert/strict';

const { resolveMenuKey, makeMenuKeyboardOperable } = await import('../../src/js/suite/launcher/keyboard-menu.js');

const LABELS = ['Preview', 'Download', 'Delete'];

test('arrows and Home/End move the active item with wrapping', () => {
    let r = resolveMenuKey('ArrowDown', { labels: LABELS, active: -1 });
    assert.equal(r.active, 0);
    r = resolveMenuKey('ArrowDown', { labels: LABELS, active: 2 });
    assert.equal(r.active, 0, 'wraps to first');
    r = resolveMenuKey('ArrowUp', { labels: LABELS, active: 0 });
    assert.equal(r.active, 2, 'wraps to last');
    assert.equal(resolveMenuKey('Home', { labels: LABELS, active: 1 }).active, 0);
    assert.equal(resolveMenuKey('End', { labels: LABELS, active: 1 }).active, 2);
    assert.equal(r.preventDefault, true);
});

test('Enter/Space activate, Escape and Tab close', () => {
    const enter = resolveMenuKey('Enter', { labels: LABELS, active: 1 });
    assert.equal(enter.activate, true);
    assert.equal(resolveMenuKey(' ', { labels: LABELS, active: 1 }).activate, true);
    const escape = resolveMenuKey('Escape', { labels: LABELS, active: 0 });
    assert.equal(escape.close, true);
    assert.equal(escape.stopPropagation, true);
    assert.equal(resolveMenuKey('Tab', { labels: LABELS, active: 0 }).close, true);
});

test('type-ahead jumps to the first label starting with the buffer', () => {
    let r = resolveMenuKey('d', { labels: LABELS, active: 0 });
    assert.equal(r.active, 1, 'd -> Download');
    assert.equal(r.buffer, 'd');
    r = resolveMenuKey('e', { labels: LABELS, active: r.active, buffer: r.buffer });
    assert.equal(r.active, 2, 'de -> Delete');
    const miss = resolveMenuKey('z', { labels: LABELS, active: 2 });
    assert.equal(miss.active, 2, 'no match keeps position');
    assert.equal(resolveMenuKey('q', { labels: [], active: -1 }).active, -1);
});

test('DOM helper is exported and tolerates missing nodes', () => {
    assert.equal(typeof makeMenuKeyboardOperable, 'function');
    assert.equal(typeof makeMenuKeyboardOperable({ menu: null, trigger: null }), 'function');
});
