// Regression: the PlexiScript minimap must be keyboard-operable. Scalar /
// attribute assertions only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { MINIMAP_KEY_STEP, minimapScrollFromKey, labelMinimap } = await import(
    '../../src/js/plexiscript/minimap-keyboard.js'
);

test('minimapScrollFromKey steps by one and clamps to bounds', () => {
    assert.equal(minimapScrollFromKey(100, 'ArrowDown', 200), 100 + MINIMAP_KEY_STEP);
    assert.equal(minimapScrollFromKey(100, 'ArrowRight', 200), 100 + MINIMAP_KEY_STEP);
    assert.equal(minimapScrollFromKey(100, 'ArrowUp', 200), 100 - MINIMAP_KEY_STEP);
    assert.equal(minimapScrollFromKey(100, 'ArrowLeft', 200), 100 - MINIMAP_KEY_STEP);
    assert.equal(minimapScrollFromKey(0, 'ArrowUp', 200), 0, 'clamped at top');
    assert.equal(minimapScrollFromKey(180, 'ArrowDown', 200), 200, 'clamped at bottom');
});

test('minimapScrollFromKey supports page jumps, Home, End, ignores other keys', () => {
    assert.equal(minimapScrollFromKey(0, 'PageDown', 1000), MINIMAP_KEY_STEP * 5);
    assert.equal(minimapScrollFromKey(1000, 'PageUp', 1000), 1000 - MINIMAP_KEY_STEP * 5);
    assert.equal(minimapScrollFromKey(500, 'Home', 1000), 0);
    assert.equal(minimapScrollFromKey(500, 'End', 1000), 1000);
    assert.equal(minimapScrollFromKey(500, 'a', 1000), null);
    assert.equal(minimapScrollFromKey(500, 'Tab', 1000), null);
});

test('labelMinimap supplies a tab stop and an accessible name', () => {
    const mini = document.createElement('div');
    labelMinimap(mini);
    assert.equal(mini.getAttribute('tabindex'), '0');
    assert.match(mini.getAttribute('aria-label'), /arrow keys/i);
});

test('wired minimap arrow key scrolls the same live viewport as the pointer path', async () => {
    const { createMinimap } = await import('../../src/js/plexiscript/minimap.js');
    const scroller = { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 };
    const view = { scrollDOM: scroller };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const code = document.createElement('pre');
    code.className = 'plexiscript-minimap-code';
    Object.defineProperty(code, 'scrollHeight', { get: () => 500 });
    el.appendChild(code);
    const vp = document.createElement('div');
    vp.className = 'plexiscript-minimap-viewport';
    el.appendChild(vp);
    el.getBoundingClientRect = () => ({ top: 0, height: 500, left: 0, width: 96 });

    const api = createMinimap({
        MODAL_ID: 'x',
        state: { minimapEl: el, showMinimap: true },
        getView: () => view,
        getContent: () => 'a\nb\nc\nd\ne\nf\ng\nh',
    });
    api.wireMinimapInteraction();

    assert.equal(el.getAttribute('tabindex'), '0', 'minimap is focusable');
    assert.match(el.getAttribute('aria-label'), /arrow keys/i, 'minimap is named');

    function key(name) {
        const e = new window.Event('keydown', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'key', { value: name });
        el.dispatchEvent(e);
        return e;
    }

    const down = key('ArrowDown');
    assert.equal(down.defaultPrevented, true, 'handled key is consumed');
    assert.equal(scroller.scrollTop, MINIMAP_KEY_STEP, 'keyboard scrolls live scrollTop by one step');
    assert.equal(vp.style.top, '25px', 'viewport indicator repainted from new scrollTop');

    key('End');
    assert.equal(scroller.scrollTop, 800, 'End jumps to bottom of scroll range');

    const other = key('Tab');
    assert.equal(other.defaultPrevented, false, 'unrelated key is left to other handlers');
    assert.equal(scroller.scrollTop, 800, 'unrelated key does not change scrollTop');
});
