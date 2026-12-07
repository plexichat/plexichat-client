/**
 * A11y regression (WCAG 4.1.3): the dedicated 2FA auth-failure announcer must
 * interrupt. #twofa-live-region is the only announcement path for disable /
 * confirm failures that write inline text without a toast (401/400 server
 * rejections, network errors). Its sibling field-error nodes are escalated to
 * role=alert / aria-live=assertive by flagTwoFAFieldError(), but this region
 * stayed role=status / aria-live=polite, so genuine auth failures were queued
 * behind other announcements. Scalar / attribute assertions only; the DOM is
 * a plain stub -- no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mod = await import(
    '../../src/js/settings/security/twofa-live-status.js?auth-failure-assertive'
);

/** Minimal document/element stub: only the members the module touches. */
function mountDocument() {
    const byId = new Map();
    const doc = {
        getElementById(id) { return byId.get(id) || null; },
        createElement(tag) { return makeElement(doc, tag); },
        body: { appendChild() {} },
    };
    function makeElement(owner, tag = 'div') {
        const attrs = new Map();
        let id = '';
        const el = {
            tagName: String(tag).toUpperCase(),
            parentNode: null,
            textContent: '',
            classList: { contains: () => false },
            setAttribute(name, value) { attrs.set(name, String(value)); },
            getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
            insertBefore(child) { child.parentNode = this; return child; },
            appendChild(child) { child.parentNode = this; return child; },
            get id() { return id; },
            set id(value) { id = String(value); if (id) byId.set(id, el); },
        };
        return el;
    }
    // Anchor the region the way settings.html does: next to the inline error.
    const anchor = makeElement(doc);
    anchor.id = '2fa-error';
    const parent = makeElement(doc);
    parent.insertBefore(anchor);
    return { doc, byId };
}

// Module-level owner hook only needs a stub window; calls below pass the
// document explicitly, so no happy-dom globals are required.
globalThis.window = globalThis.window || { addEventListener() {}, removeEventListener() {} };

test('a genuine 2FA auth failure is announced by an assertive alert region', () => {
    const { doc, byId } = mountDocument();
    assert.equal(mod.announceTwoFAStatus('Invalid password or 2FA code', doc), true);

    const region = byId.get(mod.TWOFA_LIVE_REGION_ID);
    assert.ok(region, 'the persistent failure region is mounted');
    assert.equal(region.getAttribute('role'), 'alert');
    assert.equal(region.getAttribute('aria-live'), 'assertive');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.textContent, 'Invalid password or 2FA code');
});

test('dedupe, replacement and account switch keep the failure region assertive', () => {
    const { doc, byId } = mountDocument();
    const copy = 'Invalid code. Make sure you entered the code from your authenticator app.';
    mod.announceTwoFAStatus(copy, doc);
    const region = byId.get('twofa-live-region');
    assert.equal(region.textContent, copy);
    mod.announceTwoFAStatus(copy, doc);
    assert.equal(region.textContent, copy, 'identical copy is not re-announced');
    mod.announceTwoFAStatus('Failed to disable 2FA: network error', doc);
    assert.equal(region.textContent, 'Failed to disable 2FA: network error');
    assert.equal(region.getAttribute('aria-live'), 'assertive', 'escalation is sticky');
    assert.equal(mod.clearTwoFAStatus(doc), true);
    assert.equal(region.textContent, '', 'a stale failure is not read after a switch');
    assert.equal(region.getAttribute('role'), 'alert');
});

test('routine confirmations keep their polite success-toast path', () => {
    const js = readFileSync(new URL('../../src/js/settings/security/twofa.js', import.meta.url), 'utf8');
    assert.equal(js.includes("window.showToast('Two-factor authentication disabled.', 'success')"), true);
    assert.equal(js.includes("window.showToast('Two-factor authentication enabled successfully!', 'success')"), true);
    const utils = readFileSync(new URL('../../src/js/settings/utils.js', import.meta.url), 'utf8');
    assert.equal(utils.includes("toast.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite')"), true);
});
