/**
 * Regression: #oauth-status (oauth-callback.html) is a polite status region so
 * progress copy ("Please wait.", "Enter your 2FA code") is announced without
 * interrupting. showOAuthError() escalates it to role=alert for a failed,
 * denied or expired flow but left the explicit aria-live="polite" in place.
 * An explicit aria-live overrides the alert role's implicit assertiveness, so
 * the failure was queued politely behind other speech - the same downgrade
 * f9638fa0 fixed for the prompt / dialog-stack validation errors.
 *
 * Scalar source assertions only: importing the entry module boots the whole
 * callback page, so the policy is pinned at the source level like the sibling
 * oauth-callback-error-focus test (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/oauth-callback.html', import.meta.url);
const JS_URL = new URL('../../src/js/entry-oauth-callback.js', import.meta.url);

test('OAuth failures escalate #oauth-status to assertive, not just role=alert', () => {
    const html = readFileSync(HTML_URL, 'utf8');
    const statusTag = html.match(/<[a-z]+\b[^>]*\bid=["']oauth-status["'][^>]*>/i);
    assert.ok(statusTag, '#oauth-status must exist in oauth-callback.html');
    assert.match(
        statusTag[0],
        /\baria-live\s*=\s*["']polite["']/i,
        'routine OAuth progress stays polite by default',
    );

    const js = readFileSync(JS_URL, 'utf8');
    const helper = (js.match(/function showOAuthError[\s\S]*?\n\}/) || [])[0] || '';
    assert.ok(helper, 'showOAuthError helper must exist');
    assert.match(
        helper,
        /setAttribute\(\s*["']role["']\s*,\s*["']alert["']\s*\)/,
        'the failure keeps its alert role',
    );
    assert.match(
        helper,
        /setAttribute\(\s*["']aria-live["']\s*,\s*["']assertive["']\s*\)/,
        'an explicit polite aria-live must not downgrade the OAuth failure alert',
    );
});
