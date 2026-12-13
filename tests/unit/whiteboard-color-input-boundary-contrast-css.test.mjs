/**
 * Whiteboard colour-swatch boundary contrast (WCAG 2.2 SC 1.4.11 --
 * Non-text Contrast).
 *
 * `.whiteboard-field input[type="color"]` is the stroke-colour control in the
 * whiteboard toolbar. Its fill is the currently selected colour, so the only
 * stable boundary identifying the control is the 1px border around it. The
 * rule used `var(--border, var(--bg-tertiary))`, which lands at 1.06-1.29:1
 * against the --bg-tertiary toolbar in the nine themes -- well below the 3:1
 * minimum. The shared `input[type="color"]` rule already uses --text-muted,
 * the lowest existing token clearing 3:1 (5.15-6.41:1 on --bg-tertiary).
 *
 * Stylesheets are read from the committed tree (git show HEAD:path), so a
 * concurrently staged or stale worktree copy cannot mask the audited change.
 * Contrast is computed from variables.css (OKLCH -> linear sRGB -> WCAG
 * luminance); scalar/boolean assertions only -- no DOM, no happy-dom diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const gitDir = resolve(repo, '.git');
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function committed(rel) {
    return execFileSync(
        'git',
        ['--git-dir=' + gitDir, '--work-tree=' + repo, 'show', `HEAD:${rel}`],
        { cwd: repo, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env },
    );
}

const cssRaw = committed('src/css/features/whiteboard.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const variablesCss = committed('src/css/base/variables.css');
const SELECTOR = '.whiteboard-field input[type="color"]';

function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated rule: ${selector}`);
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const MIN_RATIO = 3;

/** Parse `oklch(L% C hdeg)` (and unitless-L variants) into { L, C, h }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / (m[2] === '%' ? 100 : 1), C: Number(m[3]), h: Number(m[4]) };
}

/** The CSS text of one theme block (or the whole root palette when null). */
function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/** Resolve a token in a theme, following var() aliases, falling back to :root. */
function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)];
    const read = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = read(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = read(inner[1]);
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's published matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
}

const clamp = (x) => Math.min(1, Math.max(0, x));

/** WCAG relative luminance of a var() token value. */
function tokenLuminance(theme, value) {
    const alias = value.match(/var\(([^,)]+)\)/);
    assert.ok(alias, `unsupported declaration: ${value}`);
    const [r, g, b] = oklchToLinearRgb(parseOklch(resolveToken(theme, alias[1])));
    return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(b);
}

function contrast(a, b) {
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const swatchRule = ruleBody(css, SELECTOR);

const borderDeclaration = swatchRule.match(/border:\s*([^;]+);/);
assert.ok(borderDeclaration, 'whiteboard colour input must declare a border');
const boundaryMatch = borderDeclaration[1].match(/(color-mix\([^;]*\)|var\([^;)]*\))/);
assert.ok(boundaryMatch, `cannot read the colour-input boundary: ${borderDeclaration[1]}`);
const boundary = boundaryMatch[1].trim();

test('whiteboard colour-swatch boundary clears 3:1 on the toolbar in every theme', () => {
    for (const theme of THEMES) {
        const edge = tokenLuminance(theme, boundary);
        const surface = tokenLuminance(theme, 'var(--bg-tertiary)');
        const ratio = contrast(edge, surface);
        assert.ok(
            ratio >= MIN_RATIO,
            `${theme ?? 'root'} whiteboard swatch boundary is ${ratio.toFixed(2)}:1 on --bg-tertiary (need >= 3:1)`,
        );
    }
});

test('boundary is a single theme token, not a literal, fallback or blend', () => {
    assert.match(boundary, /^var\(--[\w-]+\)$/, `boundary must be one token, got: ${boundary}`);
    assert.doesNotMatch(boundary, /rgb\(|oklch\(|#|color-mix\(/i);
    assert.doesNotMatch(borderDeclaration[1], /var\(--[\w-]+\s*,/,
        'no var() fallback remains on the boundary');
});

test('swatch geometry is unchanged', () => {
    assert.match(swatchRule, /width:\s*30px\s*;/, '30px width preserved');
    assert.match(swatchRule, /height:\s*26px\s*;/, '26px height preserved');
    assert.match(swatchRule, /border-radius:\s*6px\s*;/, 'radius preserved');
    assert.match(swatchRule, /cursor:\s*pointer\s*;/, 'pointer cursor preserved');
});
