/**
 * Reduced-motion regression: the jump-target highlight is the only cue that
 * marks WHICH message a jump (search, reply, pin, bookmark, artifact) landed
 * on. It was a pure animation, and the global prefers-reduced-motion clamp in
 * base/reset.css shrinks every animation to 0.01ms -- so reduced-motion users
 * saw no cue at all. Keep a STATIC accent marker for the same time window
 * instead (motion is never the only carrier of the information), and make
 * sure the marker is bounded so it cannot linger forever.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

/** Every balanced `@media (prefers-reduced-motion: reduce)` block in a sheet. */
function reducedMotionBlocks(css) {
    const blocks = [];
    const marker = '@media (prefers-reduced-motion: reduce)';
    let from = 0;
    for (;;) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        const open = css.indexOf('{', at);
        let depth = 0;
        let end = open;
        for (; end < css.length; end += 1) {
            if (css[end] === '{') depth += 1;
            else if (css[end] === '}' && (depth -= 1) === 0) break;
        }
        blocks.push(css.slice(open + 1, end));
        from = end + 1;
    }
    return blocks;
}

test('reduced motion keeps a static highlight on the jumped-to message', () => {
    const guard = reducedMotionBlocks(read('src/css/features/messages.css'))
        .find((block) => block.includes('.message.highlight'));
    assert.ok(guard, 'messages.css must carry a reduced-motion guard for .message.highlight');
    assert.match(guard, /animation:\s*none/, 'the flash must be cancelled');
    assert.match(
        guard,
        /background-color:\s*rgb\(var\(--accent-rgb\),\s*0\.3\)/,
        'the static marker must reuse the flash accent so the cue survives',
    );
});

test('reduced motion keeps a static ring on the artifact message', () => {
    const guard = reducedMotionBlocks(read('src/css/features/artifacts.css'))
        .find((block) => block.includes('.artifact-message-highlight'));
    assert.ok(guard, 'artifacts.css must carry a reduced-motion guard for .artifact-message-highlight');
    assert.match(guard, /animation:\s*none/, 'the pulse must be cancelled');
    assert.match(
        guard,
        /box-shadow:\s*0 0 0 2px var\(--accent\)/,
        'the static ring must reuse the pulse accent so the cue survives',
    );
});

// ---- JS lifecycle: the fallback must be bounded and single-target ----------

function makeMessage() {
    const classes = new Set();
    return {
        classes,
        classList: {
            add: (name) => classes.add(name),
            remove: (name) => classes.delete(name),
        },
        get offsetWidth() { return 100; },
        scrollIntoView() {},
        setAttribute() {},
        focus() {},
    };
}

const first = makeMessage();
const second = makeMessage();
let current = first;

globalThis.window = {
    location: { origin: 'https://plexichat.example' },
    matchMedia: () => ({ matches: true }),
};
globalThis.document = {
    querySelector: () => current,
    getElementById: () => null,
    activeElement: null,
};

const timers = new Map();
let nextTimerId = 1;
globalThis.setTimeout = (callback, delay) => {
    const id = nextTimerId;
    nextTimerId += 1;
    timers.set(id, { callback, delay });
    return { id, unref() {} };
};
globalThis.clearTimeout = (handle) => {
    if (handle && typeof handle === 'object') timers.delete(handle.id);
};

const { scrollToMessage } = await import('../../src/js/ui/markdown.js');

test('the jump highlight is single-target and cleared with the 2.5s CSS window', () => {
    current = first;
    scrollToMessage('m-1');
    assert.equal(first.classes.has('highlight'), true, 'the first jump marks its target');

    const firstTimer = [...timers.values()].at(-1);
    assert.equal(firstTimer.delay, 2500, 'the JS window must match the 2.5s CSS cue');

    current = second;
    scrollToMessage('m-2');
    assert.equal(first.classes.has('highlight'), false, 'a later jump moves the cue');
    assert.equal(second.classes.has('highlight'), true);
    assert.equal(timers.size, 1, 'the earlier timer is cleared, not stacked');

    [...timers.values()].at(-1).callback();
    assert.equal(second.classes.has('highlight'), false, 'the static fallback must not linger');
});
