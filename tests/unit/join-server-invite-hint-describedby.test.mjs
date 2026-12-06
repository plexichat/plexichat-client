// Accessibility regression: the Join Server modal shows a visible help line
// under the "Invite Code or Link" input ("Invites look like hT4kLp9 or
// https://..."), but the <p class="form-help"> had no id and the #invite-code
// input had no aria-describedby, so assistive tech never read it. The field
// also carried a native `required` without the matching `aria-required`, so
// its required state was not exposed to AT.
//
// Assertions are scalar/boolean only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const APP_HTML = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');

const inviteTag = APP_HTML.match(/<input[^>]*id="invite-code"[^>]*>/)?.[0] ?? '';
const hintTag = APP_HTML.match(/<p[^>]*id="invite-code-hint"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? '';

test('the Invite Code input references its visible hint via aria-describedby', () => {
    assert.ok(inviteTag, 'the #invite-code input is present in app.html');
    assert.match(inviteTag, /\baria-describedby="invite-code-hint"/, 'input links the hint');
});

test('the Join Server invite field exposes its native required state to AT', () => {
    assert.match(inviteTag, /\brequired\b/, 'field is natively required');
    assert.match(inviteTag, /\baria-required="true"/, 'required state is exposed');
});

test('the linked hint is the visible invite-format help text', () => {
    assert.ok(hintTag, 'a #invite-code-hint element exists in app.html');
    assert.ok(!/\bhidden\b/.test(hintTag), 'the hint is not hidden');
    assert.match(hintTag, /Invites look like/, 'the hint keeps its visible help copy');
});
