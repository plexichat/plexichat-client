/**
 * WCAG 1.4.10 reflow guard for the voice-panel channel-name row.
 *
 * `.voice-channel-name` is a flex row with a leading Phosphor icon and a
 * user-supplied channel name written by showVoicePanel(). The name can be a
 * single unbreakable token; as an anonymous flex item its automatic minimum
 * size pinned the row to the full name, widening the narrow sidebar and
 * clipping the tail at 320px / 200% zoom. The fix keeps the icon inline and
 * ellipsizes the name at the panel edge, matching .channel-item and
 * .voice-participant-name. Scalar string/attribute assertions only — no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('long channel names ellipsize at the panel edge instead of widening the sidebar', () => {
    const row = blockFor('.voice-channel-name');
    assert.match(row, /display:\s*block\s*;/, 'icon and name share one inline line');
    assert.doesNotMatch(row, /display:\s*flex\s*;/, 'no flex row to pin min-content width');
    assert.match(row, /min-width:\s*0\s*;/, 'allow the row to shrink below min-content');
    assert.match(row, /overflow:\s*hidden\s*;/, 'clip the overflowing tail');
    assert.match(row, /text-overflow:\s*ellipsis\s*;/, 'clipped names end in an ellipsis');
    assert.match(row, /white-space:\s*nowrap\s*;/, 'the name stays on one line');
    assert.doesNotMatch(row, /gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('icon gutter is token-backed and original ink/size are untouched', () => {
    const row = blockFor('.voice-channel-name');
    assert.match(row, /font-weight:\s*600\s*;/, 'weight unchanged');
    assert.match(row, /color:\s*var\(--success\)\s*;/, 'success ink unchanged');
    assert.match(row, /font-size:\s*0\.8125rem\s*;/, 'font size unchanged');
    const icon = blockFor('.voice-channel-name::before');
    assert.match(icon, /content:\s*"\\f59d"/, 'channel glyph unchanged');
    assert.match(icon, /font-family:\s*Phosphor/, 'icon font unchanged');
    assert.match(icon, /font-size:\s*var\(--text-xs\)\s*;/, 'icon size token unchanged');
    assert.match(icon, /margin-right:\s*var\(--space-2xs\)\s*;/, 'gutter uses an existing spacing token');
});

test('live markup supplies the user-supplied channel name (non-vacuity)', () => {
    assert.match(JS, /class="voice-channel-name"/, 'voice panel mounts the row in live JS');
    assert.match(JS, /channelName\.textContent\s*=\s*channel\.name/, 'a user-supplied channel name is written into it');
});
