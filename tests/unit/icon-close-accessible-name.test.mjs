// A11y regression: icon-only dismiss controls whose only visible content is a
// bare "×" glyph must expose a concrete accessible name, so screen readers can
// tell them apart when several appear in one dialog. Scalar source checks only
// -- no happy-dom DOM construction or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function src(rel) {
    return readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

// Window of source lines around each `className = "icon-btn"` assignment.
function iconButtonWindows(text) {
    const lines = text.split('\n');
    const windows = [];
    for (let i = 0; i < lines.length; i++) {
        if (/\.className\s*=\s*["']icon-btn\b/.test(lines[i])) {
            windows.push(lines.slice(i, i + 4).join('\n'));
        }
    }
    return windows;
}

const CASES = [
    {
        file: 'src/js/app/init.js',
        labels: ['Remove poll option'],
        glyphs: [/&times;/],
    },
    {
        file: 'src/js/plexiscript/project-files.js',
        labels: ['Close PlexiStash picker'],
        glyphs: [/\\u00d7/],
    },
    {
        file: 'src/js/plexiscript/vcs-panel.js',
        labels: ['Close commit panel', 'Close uncommitted changes', 'Close file diff'],
        glyphs: [/\\u00d7/, /\\u00d7/, /\\u00d7/],
    },
    {
        file: 'src/js/plexiscript/vcs-workbench.js',
        labels: ['Close diff panel'],
        glyphs: [/\\u00d7/],
    },
];

for (const c of CASES) {
    test(`${c.file}: bare glyph preserved on every icon-only button`, () => {
        const windows = iconButtonWindows(src(c.file));
        assert.equal(windows.length, c.labels.length, 'unexpected icon-btn button count');
        windows.forEach((w, i) => assert.match(w, c.glyphs[i], `button #${i + 1} glyph preserved`));
    });

    test(`${c.file}: every icon-only button has a concrete accessible name`, () => {
        const windows = iconButtonWindows(src(c.file));
        assert.equal(windows.length, c.labels.length, 'unexpected icon-btn button count');
        windows.forEach((w, i) => {
            const label = c.labels[i];
            assert.match(
                w,
                new RegExp(`setAttribute\\(\\s*["']aria-label["']\\s*,\\s*["']${label}["']\\s*\\)`),
                `button #${i + 1} must expose aria-label "${label}"`,
            );
        });
    });
}
