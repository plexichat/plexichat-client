// Accessibility regression: the "Create/Edit Application" form in Settings
// shows a visible help line under the Application Name input
// ("The name of your application, displayed to users during OAuth."), but the
// <p class="form-help"> had no id and the #app-name input had no
// aria-describedby, so assistive tech never read it. That form uses its own
// error handling (not the shared form-field-errors helper), so the field-error
// wiring covering other forms never linked this hint.
//
// Assertions are scalar/boolean only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS_HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const appNameTag = SETTINGS_HTML.match(/<input[^>]*id="app-name"[^>]*>/)?.[0] ?? '';
const hintTag = SETTINGS_HTML.match(/<p[^>]*id="app-name-hint"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? '';

test('the Application Name input references its visible hint via aria-describedby', () => {
    assert.ok(appNameTag, 'the #app-name input is present in settings.html');
    assert.match(appNameTag, /\baria-describedby="app-name-hint"/, 'input links the hint');
});

test('the linked hint is the visible help text and is not hidden', () => {
    assert.ok(hintTag, 'a #app-name-hint element exists in settings.html');
    assert.ok(!/\bhidden\b/.test(hintTag), 'the hint is not hidden');
    assert.match(hintTag, /displayed to users during OAuth/, 'the hint keeps its visible help copy');
});
