import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const { sanitizeExportedHtml, isUnsafeExportUrl } = await import(
    '../../src/js/plexiscribe/export-sanitize.js'
);

/** Run the sanitizer through the regex fallback (no DOMParser global). */
function withoutDomParser(fn) {
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'DOMParser');
    const original = globalThis.DOMParser;
    delete globalThis.DOMParser;
    try {
        return fn();
    } finally {
        if (had) globalThis.DOMParser = original;
        else delete globalThis.DOMParser;
    }
}

/** Run the sanitizer through its DOMParser branch using happy-dom. */
function withHappyDomParser(fn) {
    const window = new Window();
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'DOMParser');
    const original = globalThis.DOMParser;
    globalThis.DOMParser = window.DOMParser;
    try {
        return fn();
    } finally {
        if (had) globalThis.DOMParser = original;
        else delete globalThis.DOMParser;
    }
}

const ACTIVE_PAYLOAD = [
    '<a href="data:text/html,<script>alert(1)</script>">data-link</a>',
    '<img src="data:text/html;base64,PHNjcmlwdD4=" alt="data-img">',
    '<a href="vbscript:msgbox(1)">vbs-link</a>',
    '<a href="file:///etc/passwd">file-link</a>',
    '<a href="//evil.example/x">protorel-link</a>',
    '<a href="jav&#x61;script:alert(1)">obfuscated-link</a>',
    '<a href="ｊａｖａｓｃｒｉｐｔ:alert(1)">fullwidth-link</a>',
    '<div srcdoc="<script>alert(1)</script>">plain-div</div>',
    '<base href="https://evil.example/">',
].join('');

function assertNoActiveContent(out, label) {
    const lowered = out.toLowerCase();
    assert.ok(!lowered.includes('data:text/html'), `${label}: data:text/html removed`);
    assert.ok(!lowered.includes('vbscript:'), `${label}: vbscript: removed`);
    assert.ok(!lowered.includes('file:'), `${label}: file: removed`);
    assert.ok(!lowered.includes('//evil.example'), `${label}: protocol-relative removed`);
    assert.ok(!lowered.includes('javascript:'), `${label}: javascript: removed`);
    assert.ok(!lowered.includes('srcdoc='), `${label}: srcdoc attribute removed`);
    assert.ok(!lowered.includes('<base'), `${label}: base removed`);
    assert.ok(out.includes('data-link'), `${label}: plain content still rendered`);
}

for (const [name, run] of [
    ['regex fallback', withoutDomParser],
    ['DOMParser branch', withHappyDomParser],
]) {
    test(`${name}: strips data:/vbscript:/file:/protocol-relative URLs, srcdoc and base`, () => {
        assertNoActiveContent(run(() => sanitizeExportedHtml(ACTIVE_PAYLOAD)), name);
    });

    test(`${name}: keeps base64 raster images in src but not data: in href`, () => {
        const out = run(() => sanitizeExportedHtml(
            '<img src="data:image/png;base64,iVBORw0KGgo="><a href="data:text/html,x">bad</a>',
        ));
        assert.ok(out.includes('data:image/png;base64,iVBORw0KGgo='), `${name}: raster src kept`);
        assert.ok(!out.toLowerCase().includes('data:text/html'), `${name}: data: href removed`);
    });
}

test('isUnsafeExportUrl gates active schemes and entity/fullwidth obfuscation', () => {
    for (const evil of [
        'javascript:alert(1)',
        'jav&#x61;script:alert(1)',
        'ｊａｖａｓｃｒｉｐｔ:alert(1)',
        'vbscript:msgbox(1)',
        'data:text/html,<script>alert(1)</script>',
        'data:image/svg+xml,<svg onload=alert(1)>',
        'file:///etc/passwd',
        '//evil.example/x',
        '\\\\evil.example\\x',
    ]) {
        assert.equal(isUnsafeExportUrl(evil), true, `must reject ${evil}`);
    }
    assert.equal(isUnsafeExportUrl('https://cdn.example/a.png'), false);
    assert.equal(isUnsafeExportUrl('/media/a.png'), false);
    assert.equal(isUnsafeExportUrl('data:image/png;base64,iVBORw0KGgo=', true), false);
});
