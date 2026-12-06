// A11y: createErrorState() renders the optional "Error details" disclosure
// with a `.pcx-error-state-details pre` stack-trace viewport capped at
// max-height:160px with overflow:auto (src/css/components/states.css). The
// <pre> held only static text with no focusable descendants, so keyboard
// users could not focus and scroll it to read off-screen stack lines, and
// assistive tech exposed no named region for the viewport. Scalar/source
// attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/ui/error-state.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/components/states.css', import.meta.url);

test('error-details stack trace is a keyboard-focusable named scroll region', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(
        /const pre = document\.createElement\('pre'\);[\s\S]*?details\.append\(summary, pre\);/,
    );
    assert.ok(match, 'the error-details <pre> viewport must be rendered');
    const block = match[0];
    assert.match(block, /setAttribute\('tabindex',\s*'0'\)/, 'viewport must be in the Tab order');
    assert.match(block, /setAttribute\('role',\s*'region'\)/, 'viewport must expose region semantics');
    assert.match(block, /setAttribute\('aria-label',\s*'Error details'\)/, 'viewport must have an accessible name');
});

test('error-details viewport stays a height-bounded scroll region', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    const rule = css.match(/\.pcx-error-state-details\s+pre\s*\{[\s\S]*?overflow:\s*auto/);
    assert.ok(rule, 'the stack-trace <pre> must remain a scroll viewport');
    assert.match(rule[0], /max-height:\s*160px/, 'viewport height cap must stay intact');
});
