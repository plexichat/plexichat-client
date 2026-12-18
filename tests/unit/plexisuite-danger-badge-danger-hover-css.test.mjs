/**
 * PlexiSuite danger status-badge danger contrast regression.
 *
 * Re-audit of the remaining data-export/status badges and fills after the
 * data-export failed/denied badges moved to --danger-hover
 * (data-export-error-badge-danger-ink-css): that pair, the PlexiStash
 * high-storage fill, the offline PlexiBoard sync fill and the server
 * status dot are pinned below and stay on declared danger tokens. The
 * last status badge still inking with --error on its own wash was
 * `.plexisuite-status-badge.is-danger` (`--error` on a 12% `--error`
 * tint): computed from the live tokens it fell to ~4.43:1 in nord on
 * `--bg-elevated`, below AA for the 12px bold badge label.
 *
 * The fix tints the wash from `--danger-hover` via color-mix and inks
 * with `--danger-hover` (the stronger danger tone every theme declares,
 * as the data-export badges and storage/sync fills use); it clears AA
 * on every theme surface. Ratios are computed from the live tokens in
 * variables.css (OKLCH -> linear sRGB -> alpha composite -> WCAG
 * luminance), not hard-coded. Scalar assertions only -- no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const launcherCss = read('../../src/css/suite/launcher.css');
const settingsCss = read('../../src/css/features/settings.css');
const plexistashCss = read('../../src/css/suite/plexistash.css');
const artifactsCss = read('../../src/css/features/artifacts.css');
const inputsCss = read('../../src/css/components/inputs.css');
const statesCss = read('../../src/css/components/states.css');
const suiteShellCss = read('../../src/css/layout/suite-shell.css');
const variablesCss = read('../../src/css/base/variables.css');
const workspaceJs = read('../../src/js/suite/shared/artifact-workspace.js');
const domainItemsJs = read('../../src/js/suite/launcher/domain-items.js');
const workspaceHeaderJs = read('../../src/js/suite/shared/workspace-header.js');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        let depth = 0;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) return plain.slice(open + 1, i);
            }
        }
        assert.fail(`unbalanced CSS block for: ${selector}`);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

function themeSection(theme) {
    if (theme === null) {
        const start = variablesCss.indexOf(':root {');
        assert.notEqual(start, -1, 'missing :root block');
        const rest = variablesCss.slice(start);
        const next = rest.indexOf('\n[data-theme=', 2);
        return next > 0 ? rest.slice(0, next) : rest;
    }
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

function resolveToken(theme, name) {
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
    const readToken = (n) => {
        for (const section of sections) {
            const m = section.match(new RegExp(`${n}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    let value = readToken(name);
    for (let hops = 0; hops < 4 && value && value.startsWith('var('); hops += 1) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        value = readToken(inner[1]);
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.2914855480 * b;
    return [
        4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3,
        -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 - 0.3413193965 * s ** 3,
        -0.0041960863 * l ** 3 - 0.7034186147 * m ** 3 + 1.7076147010 * s ** 3,
    ];
}
function linearToSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}
function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function tokenSrgb(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name))).map(linearToSrgb);
}
function tokenLin(theme, name) {
    return oklchToLinearRgb(parseOklch(resolveToken(theme, name)));
}
function washContrast(theme, inkName, washName, alpha, surface) {
    const bg = tokenSrgb(theme, surface);
    const wash = tokenSrgb(theme, washName);
    const washed = wash.map((v, i) => v * alpha + bg[i] * (1 - alpha)).map(srgbToLinear);
    return contrastLin(tokenLin(theme, inkName), washed);
}
function flatContrast(theme, inkName, surface) {
    return contrastLin(tokenLin(theme, inkName), tokenLin(theme, surface));
}

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];

test('danger badge is emitted with a small bold label (non-vacuity)', () => {
    assert.match(domainItemsJs, /plexisuite-status-badge is-\$\{statusTone\(item\.status\)\}/,
        'artifact cards mount the badge with the statusTone tone');
    assert.match(workspaceJs, /tone === 'deleted' \|\| tone === 'archived'\) return 'danger'/,
        'deleted/archived statuses reach the danger tone');
    assert.match(workspaceHeaderJs, /plexisuite-status-badge is-\$\{badge\.tone/,
        'workspace header mounts the same badge with a caller tone');
    const base = blockFor(launcherCss, '.plexisuite-status-badge');
    assert.match(base, /font-size:\s*var\(--text-xs\)\s*;/, 'the 4.5:1 AA floor applies');
    assert.match(base, /font-weight:\s*600\s*;/, 'the label is bold');
});

test('is-danger wash and ink come from --danger-hover, not --error', () => {
    const block = blockFor(launcherCss, '.plexisuite-status-badge.is-danger');
    assert.match(block,
        /background:\s*color-mix\(in srgb, var\(--danger-hover\) 12%, transparent\)\s*;/,
        'is-danger wash must be tinted from --danger-hover');
    assert.match(block, /color:\s*var\(--danger-hover\)\s*;/,
        'is-danger ink must be --danger-hover');
    assert.doesNotMatch(block, /var\(--error\)|#ef4444|220,\s*53,\s*69/,
        'is-danger must not reference --error ink/wash or a hardcoded red');
    assert.match(variablesCss, /--danger-hover:\s*oklch\(/,
        'the --danger-hover token must be declared in the design system');
});

test('the old --error pair fell below AA on the nord --bg-elevated surface (non-vacuity)', () => {
    const before = washContrast('nord', '--error', '--error', 0.12, '--bg-elevated');
    assert.ok(before < 4.5,
        `expected old --error on its wash to fail AA (nord/--bg-elevated), got ${before.toFixed(2)}:1`);
});

test('--danger-hover ink on its own 12% wash clears AA in every theme on every surface', () => {
    for (const theme of THEMES) {
        for (const surface of SURFACES) {
            const ratio = washContrast(theme, '--danger-hover', '--danger-hover', 0.12, surface);
            assert.ok(ratio >= 4.5,
                `${theme ?? 'root'} ${surface}: --danger-hover badge = ${ratio.toFixed(2)}:1, expected >= 4.5:1`);
        }
    }
});

test('re-audit: remaining data-export/status danger badges and fills stay on declared tokens', () => {
    for (const selector of ['.data-export-status.failed', '.data-export-status.denied']) {
        const block = blockFor(settingsCss, selector);
        assert.match(block, /color:\s*var\(--danger-hover\)\s*;/,
            `${selector} stays on --danger-hover ink`);
        assert.doesNotMatch(block, /--error-soft|220,\s*53,\s*69/,
            `${selector} must not return to the undefined --error-soft fallback`);
    }
    const high = blockFor(plexistashCss, '.plexistash-storage-fill.is-high');
    assert.match(high, /background:\s*var\(--danger-hover\)\s*;/,
        'high-storage fill stays on --danger-hover');
    const offline = blockFor(artifactsCss, '.plexiboard-sync-status[data-connection="offline"] .plexiboard-sync-fill');
    assert.match(offline, /background:\s*var\(--danger-hover\)\s*;/,
        'offline sync fill stays on --danger-hover');
    const dot = blockFor(inputsCss, '.server-status-dot.err');
    assert.match(dot, /background:\s*var\(--error\b/,
        'status dot paints the declared --error token');
    assert.match(variablesCss, /--error:\s*oklch\(/,
        '--error is declared, so dot/badge fallbacks never apply');
    assert.doesNotMatch(variablesCss, /--error-soft\s*:|--destructive\s*:|--text-danger\s*:/,
        'no theme declares the undefined danger tokens audited here');
    // Flat --danger/--error inks below clear AA on the surfaces their
    // chips actually rest on, in every theme (token-computed).
    const chip = blockFor(statesCss, '.pcx-status-chip--sync-failed');
    assert.match(chip, /color:\s*var\(--danger\)\s*;/, 'sync-failed chip keeps --danger ink');
    for (const theme of THEMES) {
        const ratio = flatContrast(theme, '--danger', '--bg-tertiary');
        assert.ok(ratio >= 4.5,
            `${theme ?? 'root'}: sync-failed chip --danger on --bg-tertiary = ${ratio.toFixed(2)}:1`);
    }
    const suiteChip = blockFor(suiteShellCss, ".suite-status-chip[data-status='error']");
    assert.match(suiteChip, /color:\s*var\(--error/,
        'suite status chip keeps the declared --error token (no literal red)');
    for (const theme of THEMES) {
        const ratio = flatContrast(theme, '--error', '--bg-secondary');
        assert.ok(ratio >= 4.5,
            `${theme ?? 'root'}: suite-chip --error on --bg-secondary = ${ratio.toFixed(2)}:1`);
    }
});
