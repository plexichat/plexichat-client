/**
 * Context-menu danger-ink contrast regression.
 *
 * `.context-menu-item.danger` labelled destructive rows (Delete, Leave,
 * Block, ...) in `--error`. That ink clears AA on `--bg-elevated` in every
 * theme, but a danger row does not rest on `--bg-elevated` alone: its own
 * `:hover` rule paints `color-mix(in srgb, var(--error) 12%, transparent)`
 * over the elevated surface, and on that tint `--error` fell to ~4.4:1 in
 * the nord theme -- below WCAG AA's 4.5:1 for the row's 13px label
 * (`.context-menu-item` is `font-size: 0.8125rem`, normal text). The nord
 * danger-token fix asserted AA only against the flat theme surfaces
 * (button fills, `--bg-hover`), never against this tinted hover surface.
 *
 * The fix inks danger rows (label and icon) with `--danger-hover`, the
 * stronger danger tone each theme already declares -- deepened in light,
 * lightened in dark/nord -- and leaves the hover tint itself unchanged.
 * `--danger-hover` clears 4.5:1 on both `--bg-elevated` and the hover tint
 * in every theme. Status icons keep `--error`: at 18px they are non-text
 * graphics held to 3:1, which `--error` clears everywhere.
 *
 * Stylesheets are read from committed HEAD blobs (cat-file), scalar and
 * numeric assertions only -- no DOM, no happy-dom, no deep diff. Ratios
 * are computed from the token declarations, not hard-coded.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = process.cwd() + '/.git';
const WT = process.cwd();
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const css = committed('src/css/components/context-menu.css');
const variablesCss = committed('src/css/base/variables.css');
const js = committed('src/js/ui/context-menu.js');

/** Declaration body of the first `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = selector + ' {';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block for ' + selector);
}

/** CSS text for one theme block (or the whole file when theme is null). */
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
    const sections = theme === null
        ? [variablesCss]
        : [themeSection(theme), variablesCss];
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

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.2914855480 * b;
    const lc = l ** 3, mc = m ** 3, sc = s ** 3;
    return [
        4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
        -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
        -0.0041960863 * lc + 0.7034186147 * mc + 1.7076147010 * sc,
    ];
}

function linearToSrgb(lin) {
    return lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
}
function srgbToLinear(srgb) {
    return srgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}

function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The danger hover surface: `color-mix(in srgb, var(--error) 12%,
 * transparent)` painted over the opaque `--bg-elevated` menu surface.
 * srgb interpolation mixes the gamma-encoded channels.
 */
function dangerHoverTintLin(theme) {
    const err = linearToSrgb(oklchToLinearRgb(
        parseOklch(resolveToken(theme, '--error'))));
    const elev = linearToSrgb(oklchToLinearRgb(
        parseOklch(resolveToken(theme, '--bg-elevated'))));
    const mixed = err.map((v, i) => v * 0.12 + elev[i] * 0.88);
    return srgbToLinear(mixed);
}

function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

test('danger rows are live and their label is small text held to AA', () => {
    assert.match(js, /item\.danger \? ' danger' : ''/,
        'context-menu.js emits the danger class on destructive rows');
    const item = ruleFor(css, '.context-menu-item');
    assert.match(item, /font-size:\s*0\.8125rem\s*;/,
        'menu labels are 13px normal text, so the 4.5:1 floor applies');
    assert.match(item, /color:\s*var\(--text-primary\)\s*;/,
        'non-danger rows keep the primary ink');
});

test('danger ink uses --danger-hover; the hover tint is untouched', () => {
    assert.match(ruleFor(css, '.context-menu-item.danger'),
        /color:\s*var\(--danger-hover\)\s*;/,
        'danger label must use the stronger danger tone');
    assert.match(ruleFor(css, '.context-menu-item.danger i.ph'),
        /color:\s*var\(--danger-hover\)\s*;/,
        'danger icon must match the label ink');
    assert.match(ruleFor(css, '.context-menu-item.danger:hover'),
        /background:\s*color-mix\(in srgb,\s*var\(--error\)\s+12%,\s*transparent\)\s*;/,
        'the 12% error hover tint itself is unchanged');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the previous --error ink failed AA on the nord hover tint (non-vacuity)', () => {
    const before = contrastLin(tokenLin('nord', '--error'), dangerHoverTintLin('nord'));
    assert.ok(before < 4.5,
        `nord --error on its hover tint was ${before.toFixed(2)}:1 (expected < 4.5)`);
});

test('--danger-hover clears AA on the elevated surface and its hover tint in every theme', () => {
    for (const theme of THEMES) {
        const ink = tokenLin(theme, '--danger-hover');
        const onElevated = contrastLin(ink, tokenLin(theme, '--bg-elevated'));
        assert.ok(onElevated >= 4.5,
            `${theme ?? 'root'}: danger ink on --bg-elevated was ${onElevated.toFixed(2)}:1`);
        const onTint = contrastLin(ink, dangerHoverTintLin(theme));
        assert.ok(onTint >= 4.5,
            `${theme ?? 'root'}: danger ink on its hover tint was ${onTint.toFixed(2)}:1`);
    }
});
