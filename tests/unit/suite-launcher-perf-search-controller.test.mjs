import test from 'node:test';
import assert from 'node:assert/strict';

const {
    createSearchController,
    getSearchController,
} = await import('../../src/js/suite/launcher/search-controller.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('rapid keystrokes collapse into a single search', async () => {
    const c = createSearchController({ debounceMs: 20 });
    let calls = 0;
    const seen = [];
    const task = ({ generation }) => { calls += 1; seen.push(generation); return calls; };

    const a = c.run(task);
    await wait(4);
    const b = c.run(task);
    await wait(4);
    const d = c.run(task);

    const [ra, rb, rd] = await Promise.all([a, b, d]);
    assert.equal(ra.cancelled, true, 'superseded waits resolve as cancelled');
    assert.equal(rb.cancelled, true);
    assert.equal(rd, 1, 'only the final search actually ran');
    assert.equal(calls, 1);
    assert.deepEqual(seen, [3]);
});

test('a newer search aborts the previous in-flight task', async () => {
    const c = createSearchController({ debounceMs: 5 });
    let firstSignal;
    const first = c.run(async ({ signal }) => {
        firstSignal = signal;
        await wait(200); // simulate a slow in-flight request
        return { query: 'first' };
    });
    await wait(20); // let the first task start
    assert.equal(c.inFlight, true);
    const second = c.run(async () => ({ query: 'second' }));

    const r1 = await first;
    assert.equal(r1.cancelled, true);
    assert.equal(firstSignal.aborted, true, 'in-flight request was aborted');
    assert.equal((await second).query, 'second');
});

test('cancel settles the pending wait and clears in-flight state', async () => {
    const c = createSearchController({ debounceMs: 50 });
    const p = c.run(() => 'never');
    assert.equal(c.pending, true);
    c.cancel();
    assert.equal((await p).cancelled, true);
    assert.equal(c.pending, false);
    assert.equal(c.inFlight, false);

    const c2 = createSearchController({ debounceMs: 5 });
    await assert.rejects(
        c2.run(() => { throw new Error('boom'); }),
        /boom/,
        'synchronous task errors reject the waiter',
    );
});

test('getSearchController is a shared singleton', () => {
    assert.equal(getSearchController(), getSearchController());
    assert.equal(typeof getSearchController().run, 'function');
});
