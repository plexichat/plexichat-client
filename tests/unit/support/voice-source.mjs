/**
 * The voice module as one plain script, for the DOM tests that `window.eval` it.
 *
 * voice.js was split into a state module and four method groups, so it now
 * carries static imports and can no longer be evaluated as a classic script:
 * every DOM test that evals it died with "Cannot use import statement outside a
 * module" before reaching an assertion. Stripping the import/export syntax and
 * concatenating the dependencies in load order restores what those tests
 * exercise -- one script that assigns window.VoiceManager.
 *
 * The storage helpers are stubbed: these tests drive signalling, not
 * persistence, and a refused storage area has its own tests.
 */
import fs from 'node:fs';

const MODULES = [
    'voice/ids.js',
    'voice/media-permission.js',
    'voice/state.js',
    'voice/ui.js',
    'voice/session.js',
    'voice/connection.js',
    'voice/media.js',
    'voice.js',
];

const STUBS = `var readStorage = function () { return null; };
var writeStorage = function () {};
`;

function asPlainScript(source) {
    return source
        .split('\n')
        .filter((line) => !/^import\s/.test(line) && !/^\}\s*from\s+['"]/.test(line))
        .map((line) =>
            line.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/, ''),
        )
        .join('\n');
}

/** @returns {string} voice.js and its dependencies concatenated as a classic script. */
export function voiceSource() {
    return (
        STUBS
        + MODULES.map((rel) =>
            asPlainScript(
                fs.readFileSync(new URL(`../../../src/js/${rel}`, import.meta.url), 'utf8'),
            ),
        ).join('\n')
    );
}
