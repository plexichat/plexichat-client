/**
 * HTML entry points are part of the link-attack surface too. The existing
 * check-unsafe-links.mjs lint only walks src/js, so a target="_blank" anchor
 * written directly in an HTML file is never checked. A blank-target link
 * without `noopener` lets the opened page reach back through window.opener
 * (reverse-tabnabbing); without `noreferrer` it leaks the referring URL,
 * which on the settings app can include server/deployment details.
 *
 * This pins every HTML file under src/ to the same standard the JS lint
 * already enforces: blank-target links must carry BOTH tokens, and no entry
 * page may use a javascript: URL or an insecure http:// resource URL.
 *
 * Run with: node --test tests/unit/html-link-security.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

function htmlFiles(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            if (name !== 'node_modules' && name !== 'dist') htmlFiles(full, out);
        } else if (name.endsWith('.html')) {
            out.push(full);
        }
    }
    return out;
}

const files = htmlFiles(SRC);

test('HTML entry points were discovered', () => {
    assert.ok(files.length >= 8, `expected the HTML entry pages, found ${files.length}`);
});

test('every target="_blank" link carries rel="noopener noreferrer"', () => {
    for (const file of files) {
        const source = readFileSync(file, 'utf8');
        for (const match of source.matchAll(/<a\b[^>]*>/gis)) {
            const tag = match[0];
            if (!/\btarget\s*=\s*["']_blank["']/i.test(tag)) continue;
            const rel = /\brel\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] || '';
            const tokens = rel.toLowerCase().split(/\s+/);
            assert.ok(
                tokens.includes('noopener') && tokens.includes('noreferrer'),
                `${file}: blank-target link is missing noopener/noreferrer: ${tag.trim()}`,
            );
        }
    }
});

test('no HTML entry point uses a javascript: URL', () => {
    for (const file of files) {
        const source = readFileSync(file, 'utf8');
        assert.doesNotMatch(
            source,
            /\b(?:href|src|action)\s*=\s*["']\s*javascript:/i,
            `${file} contains a javascript: URL`,
        );
    }
});

test('no HTML entry point loads a resource over insecure http://', () => {
    for (const file of files) {
        const source = readFileSync(file, 'utf8');
        assert.doesNotMatch(
            source,
            /\b(?:href|src)\s*=\s*["']http:\/\//i,
            `${file} loads an insecure http:// resource`,
        );
    }
});
