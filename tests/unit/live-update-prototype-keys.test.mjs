import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// live-update.js indexes its handler/listener maps with event names that come
// straight from gateway DISPATCH frames. With plain `{}` maps those names
// resolve inherited Object.prototype members: a frame named `hasOwnProperty`
// or `valueOf` made `fn(data)` invoke an inherited method with `this` undefined
// (TypeError, aborting dispatch), `constructor` silently called `Object(data)`,
// and `on('__proto__', ...)` threw on `.push`. Both maps must therefore be
// null-prototype so only explicitly registered/handled names are ever used.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = {};

await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

test('handler and listener maps have no prototype', () => {
    assert.equal(Object.getPrototypeOf(LiveUpdate._handlers), null);
    for (const name of ['__proto__', 'constructor', 'hasOwnProperty', 'valueOf', 'toString']) {
        assert.equal(
            LiveUpdate._handlers[name],
            undefined,
            `${name} must not resolve to an inherited member`,
        );
    }
});

test('gateway names colliding with Object.prototype do not invoke inherited methods', () => {
    for (const name of [
        '__proto__', 'constructor', 'hasOwnProperty', 'valueOf', 'toString',
        'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    ]) {
        assert.doesNotThrow(
            () => LiveUpdate.handleGateway(name, { marker: name }),
            `${name} must dispatch as an unknown event, not throw`,
        );
    }
});

test('real gateway handlers and unknown-event listeners still dispatch', () => {
    let seen = null;
    const handler = (data) => { seen = data; };
    LiveUpdate.on('HARDEN_CUSTOM', handler);
    LiveUpdate.handleGateway('HARDEN_CUSTOM', { marker: 'custom' });
    assert.deepEqual(seen, { marker: 'custom' });
    LiveUpdate.off('HARDEN_CUSTOM', handler);

    globalThis.AppState.bans = {};
    LiveUpdate.handleGateway('GUILD_BAN_ADD', {
        guild_id: 'guild-1', user_id: 'user-1', reason: 'spam',
    });
    assert.equal(globalThis.AppState.bans['guild-1'].length, 1, 'mapped handlers still run');
});

test('on/emit work for names that are Object.prototype keys', () => {
    const calls = [];
    const handler = (data) => calls.push(data);
    LiveUpdate.on('__proto__', handler);
    assert.doesNotThrow(() => LiveUpdate.emit('__proto__', { marker: 'proto' }));
    assert.deepEqual(calls, [{ marker: 'proto' }]);
    LiveUpdate.off('__proto__', handler);
});
