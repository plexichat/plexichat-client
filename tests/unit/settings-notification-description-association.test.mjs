// Accessibility regression (WCAG 1.3.1 / 4.1.2): on Settings > Notifications,
// the "Desktop notifications" switch rendered the visible helper paragraph
// "Show browser notifications for new messages." without an id, and the
// switch had no aria-describedby, so assistive tech never announced the
// explanation. The helper now carries an id and the switch references it.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const inputTag = HTML.match(/<input\b[^>]*\bid="desktop-notifications"[^>]*>/)?.[0] ?? '';
const hintTag = HTML.match(/<p\b[^>]*\bid="desktop-notifications-hint"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? '';

test('the desktop notifications switch references its visible helper text', () => {
    assert.ok(inputTag, 'the #desktop-notifications control is present in settings.html');
    assert.match(inputTag, /\baria-describedby="desktop-notifications-hint"/, 'switch links the hint');
    assert.match(inputTag, /\brole="switch"/, 'existing switch role is preserved');
    assert.match(inputTag, /\btype="checkbox"/, 'control remains a native checkbox');
});

test('the linked helper is the visible notification description', () => {
    assert.ok(hintTag, 'a #desktop-notifications-hint element exists in settings.html');
    assert.match(hintTag, /class="setting-description"/, 'hint is the visible setting description');
    assert.ok(!/\bhidden\b/.test(hintTag), 'hint is not hidden');
    assert.match(hintTag, /Show browser notifications for new messages\./, 'helper copy is retained');
});

test('the idref is unique and resolves to exactly one in-page id', () => {
    const ids = (HTML.match(/id="desktop-notifications-hint"/g) || []).length;
    const refs = (HTML.match(/aria-describedby="desktop-notifications-hint"/g) || []).length;
    assert.equal(ids, 1, 'exactly one matching id');
    assert.equal(refs, 1, 'exactly one aria-describedby reference');
});
