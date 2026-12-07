import test from 'node:test';
import assert from 'node:assert/strict';

const {
    createShortcutRegistry,
} = await import('../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js');

function key(init = {}, target = null) {
    return {
        key: init.key ?? 'x',
        ctrlKey: init.ctrlKey ?? false,
        altKey: init.altKey ?? false,
        shiftKey: init.shiftKey ?? false,
        metaKey: init.metaKey ?? false,
        target,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
    };
}

test('dispatch is backed by a bounded combo index, not a full scan', () => {
    const registry = createShortcutRegistry();
    assert.equal(registry.byCombo instanceof Map, true, 'registry exposes a combo dispatch index');

    for (let i = 0; i < 400; i += 1) {
        registry.register({ id: `filler${i}`, combo: `Ctrl+Alt+Shift+Filler${i}`, handler: () => {} });
    }
    let hits = 0;
    registry.register({ id: 'target', combo: 'Ctrl+Alt+Shift+Z', handler: () => { hits += 1; } });

    assert.equal(registry.byCombo.size, 401, 'index grows with bindings, not keypresses');
    const handled = registry.handleKey(key({ key: 'Z', ctrlKey: true, altKey: true, shiftKey: true }));
    assert.equal(handled?.id === 'target', true, 'correct binding still found among many');
    assert.equal(hits === 1, true, 'handler fired exactly once');
});

test('index stays in sync across unregister and re-register (no stale state)', () => {
    const registry = createShortcutRegistry();
    let calls = 0;
    const event = key({ key: 'E', ctrlKey: true });

    registry.register({ id: 'a', combo: 'Ctrl+E', handler: () => { calls += 1; } });
    assert.equal(registry.handleKey(event)?.id === 'a', true);

    registry.unregister('a');
    assert.equal(registry.byCombo.has('Ctrl+E'), false, 'unregister removes the index bucket');
    assert.equal(registry.handleKey(event) === null, true, 'unregistered combo no longer dispatches');

    registry.register({ id: 'a', combo: 'Ctrl+E', handler: () => { calls += 1; } });
    assert.equal(registry.handleKey(event)?.id === 'a', true);

    registry.register({ id: 'a', combo: 'Ctrl+R', handler: () => { calls += 1; } });
    assert.equal(registry.byCombo.has('Ctrl+E'), false, 're-register removes the old combo key');
    assert.equal(registry.handleKey(event) === null, true, 'old combo no longer dispatches');
    assert.equal(registry.handleKey(key({ key: 'R', ctrlKey: true }))?.id === 'a', true, 'new combo dispatches');
    assert.equal(registry.byCombo.size === 1, true, 'index stays bounded after re-registration');
});

test('first-match ordering and input guards are preserved within a combo bucket', () => {
    const registry = createShortcutRegistry();
    const order = [];
    registry.register({ id: 'first', combo: 'Ctrl+K', handler: () => order.push('first') });
    registry.register({ id: 'second', combo: 'Ctrl+K', handler: () => order.push('second') });

    assert.equal(registry.handleKey(key({ key: 'K', ctrlKey: true }))?.id === 'first', true, 'first registration wins');
    assert.equal(registry.byCombo.get('Ctrl+K').length === 2, true, 'both bindings share one bucket');

    const input = { tagName: 'INPUT' };
    const inInput = key({ key: 'K', ctrlKey: true }, input);
    assert.equal(registry.handleKey(inInput) === null, true, 'no allowInInput binding fires in a text input');

    registry.unregister('first');
    assert.equal(registry.handleKey(inInput) === null, true);
    registry.register({ id: 'allowed', combo: 'Ctrl+K', handler: () => order.push('allowed'), allowInInput: true });
    assert.equal(registry.handleKey(inInput)?.id === 'allowed', true, 'allowInInput binding fires in a text input');
});
