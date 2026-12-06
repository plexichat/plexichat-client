/**
 * Regression: the Add Friend "Scan" tab rendered a live camera <video> with no
 * accessible name. Assistive tech announced a bare "video" with no indication
 * that it was the QR scanner camera preview. The element now carries an
 * explicit, descriptive aria-label.
 *
 * Scalar source-contract checks only: no happy-dom DOM deep-diff, which OOMs
 * under the capped node test runner.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');

function scannerVideoTags(source) {
    return source.match(/<video\b[^>]*\bid="qr-scanner-video"[^>]*>/g) || [];
}

test('the Add Friend scan tab has exactly one QR camera preview element', () => {
    const tags = scannerVideoTags(HTML);
    assert.equal(tags.length, 1,
        'src/app.html should contain exactly one #qr-scanner-video element');
});

test('QR scanner camera preview exposes a meaningful accessible name', () => {
    const tag = scannerVideoTags(HTML)[0];
    assert.ok(tag, 'expected the QR scanner <video> tag');
    assert.match(tag, /\baria-label="[^"]+"/,
        'the camera preview <video> must expose an aria-label');
    assert.match(tag, /\baria-label="QR code scanner camera preview"/,
        'the accessible name should describe the QR scanning preview');
    assert.doesNotMatch(tag, /\baria-label="\s*"/,
        'the aria-label must not be empty');
    assert.doesNotMatch(tag, /\baria-hidden\s*=\s*(?:true|["']true["'])/,
        'a meaningful camera preview must not be hidden from assistive tech');
});
