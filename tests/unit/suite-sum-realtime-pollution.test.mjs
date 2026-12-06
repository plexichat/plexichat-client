/**
 * Regression: the PlexiSum realtime hub keys subscriptions by an external
 * workbook id (deep links, artifact ids and gateway SUM_OP/SUM_SYNC frames).
 * With a plain `{}` registry, `subscribe('__proto__')` rewrote the map's
 * prototype and inherited keys (`constructor`, `toString`, or anything added
 * by an unrelated prototype pollution) resolved to truthy "subscriptions",
 * letting a frame for an unsubscribed workbook dispatch into a foreign
 * callback. Subscription lookup must be capability-checked: own keys only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};

const { SumRealtime } = await import('../../src/js/suite/shared/sum-realtime.js');

test('inherited object keys are never reported as subscriptions', () => {
    assert.equal(SumRealtime.has('toString'), false);
    assert.equal(SumRealtime.has('constructor'), false);
    assert.equal(SumRealtime.has('__proto__'), false);
    assert.equal(SumRealtime.has('hasOwnProperty'), false);
});

test('explicit subscriptions still dispatch, and unsubscribe removes them', () => {
    let ops = 0;
    let syncs = 0;
    SumRealtime.subscribe('wb-1', {
        baseRevision: 3,
        onOp: () => { ops += 1; },
        onSync: () => { syncs += 1; },
    });
    assert.equal(SumRealtime.has('wb-1'), true);
    SumRealtime.handleGatewayOp({ workbook_id: 'wb-1', op: { cells: [] } });
    SumRealtime.handleGatewaySync({ workbook_id: 'wb-1', revision: 4 });
    assert.equal(ops, 1);
    assert.equal(syncs, 1);
    SumRealtime.unsubscribe('wb-1');
    assert.equal(SumRealtime.has('wb-1'), false);
});

test('a __proto__ subscription cannot become a wildcard callback', () => {
    let calls = 0;
    SumRealtime.subscribe('__proto__', { onOp: () => { calls += 1; } });
    assert.equal(SumRealtime.has('__proto__'), true, 'explicit subscribe is still honored');
    // Both an arbitrary id and a well-known inherited key must stay inert.
    SumRealtime.handleGatewayOp({ workbook_id: 'never-subscribed', op: { cells: [] } });
    SumRealtime.handleGatewaySync({ workbook_id: 'constructor', revision: 1 });
    assert.equal(calls, 0, 'no inherited callback may dispatch for another workbook');
    SumRealtime.unsubscribe('__proto__');
    assert.equal(SumRealtime.has('__proto__'), false);
});

test('a prototype-polluted callback is never dispatched for an unsubscribed workbook', () => {
    let dispatched = false;
    Object.prototype.onOp = () => { dispatched = true; };
    try {
        SumRealtime.handleGatewayOp({ workbook_id: 'unsubscribed', op: { cells: [] } });
        assert.equal(dispatched, false, 'inherited handlers are not subscriptions');
    } finally {
        delete Object.prototype.onOp;
    }
});
