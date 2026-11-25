/**
 * A11Y regression for message-attachment media. Native <video>/<audio> controls
 * are keyboard operable, but they expose no name of their own: assistive tech
 * announced only "video" or "audio", with no hint of which file it was.
 *
 * Scalar source-contract check in the style of the other visual/a11y pins:
 * inspect the rendered attribute list only. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
    'utf8',
);

/** Attribute list of the media element in a video/audio attachment template. */
function mediaElementAttributes(kind) {
    const line = SOURCE.split('\n').find((l) =>
        l.includes(`class="attachment attachment-${kind}"`) && l.includes(`<${kind}`));
    assert.ok(line, `expected an ${kind} attachment template in message-renderer.js`);
    const match = new RegExp(`<${kind}([^>]*)>`).exec(line);
    assert.ok(match, `expected a <${kind}> in the ${kind} attachment template`);
    return match[1];
}

test('video and audio attachments keep native keyboard-operable controls', () => {
    for (const kind of ['video', 'audio']) {
        const attrs = mediaElementAttributes(kind);
        assert.match(attrs, /\bcontrols\b/, `${kind} must expose native controls`);
        assert.doesNotMatch(attrs, /\bautoplay\b/, `${kind} must not autoplay with sound`);
    }
});

test('video and audio attachments expose a file-specific accessible name', () => {
    for (const kind of ['video', 'audio']) {
        const attrs = mediaElementAttributes(kind);
        assert.match(attrs, /\baria-label\s*=\s*"/, `${kind} must have an accessible name`);
        assert.match(attrs, /attachmentMediaLabel\(filename/,
            `${kind} name must be derived from the filename, not a generic noun`);
    }
});

test('media label helper distinguishes video from audio and has a fallback', () => {
    assert.match(SOURCE, /function attachmentMediaLabel\(filename, kind = "media"\) \{/);
    assert.match(SOURCE, /kind === "video" \? "Video" : kind === "audio" \? "Audio" : "Media"/);
    assert.match(SOURCE, /\$\{noun\}: \$\{name\}/);
    assert.match(SOURCE, /\$\{noun\} attachment/);
});
