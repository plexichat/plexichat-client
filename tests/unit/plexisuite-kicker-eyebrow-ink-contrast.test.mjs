/**
 * PlexiSuite hero/domain kicker + eyebrow ink contrast regression (light theme).
 *
 * The hero/domain-view kicker and eyebrow (`<p class="plexisuite-kicker">`,
 * rendered by src/js/suite/launcher/domain-view.js and domain-items.js) is a
 * 14px (`--text-sm`), 600-weight text label. Its rule in suite/launcher.css
 * painted it with `color: var(--accent)` -- the raw accent *fill* token -- while
 * it sits on `.plexisuite-shell` (`--bg-primary`, white in the light theme),
 * the translucent `.plexisuite-header` (`--bg-secondary` 88%) and the
 * `.plexisuite-hero` wash (`color-mix(in srgb, var(--accent) 12%,
 * var(--bg-secondary))`). Computed from the live tokens in variables.css
 * (OKLCH -> linear sRGB -> WCAG luminance), the bright mint fill lands at
 * 1.52-1.86:1 on the light opaque surfaces and 1.70:1 on the hero wash, far
 * below AA's 4.5:1 floor for small text.
 *
 * `--accent-ink` is the declared "accent used as ink" counterpart: dark themes
 * alias it to --accent unchanged, the light theme deepens it with color-mix so
 * small text clears AA. The fix switches only the ink declaration; the shell,
 * header, hero wash, geometry and render path are untouched. Ratios are
 * computed from live token declarations, not hard-coded.
 *
 * Distinct surface from all already-fixed contrast surfaces (last-read divider
 * label, Suite context-editor Apply ink, Suite app-picker footer ink, artifact
 * type filter ink, server invite-code text, PlexiStash link value / viewer link
 * / pinned label / file-icon / view-toggle active / active tab / collection /
 * version-current / view-item, PlexiSum reconnect status / error jump / search
 * jump / wizard step chip / hidden sheet tab / resolved comment / presence chip
 * / filtered column header / format-btn / context-menu hover / outline active
 * ink, toast action ink, @mention ink, PlexiSuite breadcrumb-link hover /
 * workspace app chip / suite rail active, QR hint, reply-ref, version badge,
 * message timestamps, new-messages count ink, artifact label, help tooltip
 * badge, avatar initials, danger/error pills, friend action, inline code,
 * composer/form controls, tooltip, voice button, data-export badges,
 * status-message.success, poll voted badge, Univer chrome, bot-tag,
 * reply-not-loaded, PlexiScribe findbar / ribbon-btn / outline active ink):
 * none of those selectors cover the PlexiSuite kicker/eyebrow label.
 *
 * Scalar CSS/JS-token + numeric contrast assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const launcherCss = readFileSync(new URL('../../src/css/suite/launcher.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const domainViewJs = readFileSync(new URL('../../src/js/suite/launcher/domain-view.js', import.meta.url), 'utf8');
const domainItemsJs = readFileSync(new URL('../../src/js/suite/launcher/domain-items.js', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, brace-balanced). */
function blockFor(cssText, selector) {
    const plain = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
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

/** Parse an `oklch(L% C hdeg)` value. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / 100, C: Number(m[2]), h: Number(m[3]) };
}

/** CSS text for one theme block (or the root palette when theme is null). */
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
    const sections = [themeSection(theme), themeSection(null)].filter(Boolean);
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

/** The accent-text token: plain OKLCH alias, or the light-theme color-mix. */
function accentInk(theme) {
    const raw = resolveToken(theme, '--accent-ink');
    if (!raw.startsWith('color-mix')) return parseOklch(raw);
    const m = raw.match(/color-mix\(\s*in oklch,\s*var\(--accent\),\s*black\s+([\d.]+)%\s*\)/);
    assert.ok(m, `unexpected accent-ink mix: ${raw}`);
    const keep = 1 - Number(m[1]) / 100;
    const accent = parseOklch(resolveToken(theme, '--accent'));
    return { L: accent.L * keep, C: accent.C * keep, h: accent.h };
}

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
function oklchToLinearRgb({ L, C, h }) {
    const hr = (h * Math.PI) / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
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
function linToSrgb(lin) {
    return lin.map((x) => {
        const c = x <= 0.0031308 ? 12.92 * x : 1.055 * (x ** (1 / 2.4)) - 0.055;
        return Math.max(0, Math.min(1, c));
    });
}
function srgbToLin(rgb) {
    return rgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}
function luminance(lin) { return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; }
function contrast(ink, surfaceLin) {
    const la = luminance(oklchToLinearRgb(ink));
    const lb = luminance(surfaceLin);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const LABEL = '.plexisuite-eyebrow,\n.plexisuite-kicker';
const SHELL = '.plexisuite-shell';
const HERO = '.plexisuite-hero';
const LIGHT_SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated'];
const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const labelBlock = blockFor(launcherCss, LABEL);
const shellBlock = blockFor(launcherCss, SHELL);
const heroBlock = blockFor(launcherCss, HERO);

/** The hero background wash: color-mix(in srgb, accent P%, bg-secondary). */
function heroWashLin() {
    const m = heroBlock.match(/color-mix\(\s*in srgb,\s*var\(--accent\)\s+([\d.]+)%,\s*var\(--bg-secondary\)\s*\)/);
    assert.ok(m, 'the hero wash must mix accent into bg-secondary in sRGB');
    const pct = Number(m[1]) / 100;
    const accentSrgb = linToSrgb(oklchToLinearRgb(parseOklch(resolveToken('light', '--accent'))));
    const baseSrgb = linToSrgb(oklchToLinearRgb(parseOklch(resolveToken('light', '--bg-secondary'))));
    return srgbToLin(accentSrgb.map((c, i) => pct * c + (1 - pct) * baseSrgb[i]));
}

test('the kicker/eyebrow is small semibold text on a light shell and hero wash', () => {
    assert.match(labelBlock, /font-size:\s*var\(--text-sm\)\s*;/, 'the label is 14px small text (AA 4.5:1)');
    assert.match(labelBlock, /font-weight:\s*600\s*;/, 'the label is semibold');
    assert.match(resolveToken('light', '--text-sm'), /^0\.875rem$/, '--text-sm is 14px');
    assert.match(shellBlock, /var\(--bg-primary\)\s*;/, 'the shell is an opaque themed surface');
    assert.match(heroBlock, /color-mix\(\s*in srgb,\s*var\(--accent\)\s+[\d.]+%,\s*var\(--bg-secondary\)\)/,
        'the hero adds an accent-tinted wash');
    assert.match(domainViewJs, /eyebrow\.className\s*=\s*'plexisuite-kicker'/, 'the domain-view eyebrow is rendered');
    assert.match(domainViewJs, /eyebrow\.textContent\s*=\s*heroCopy\?\.kicker\s*\|\|\s*'App home'/, 'the eyebrow carries visible text');
    assert.match(domainItemsJs, /kicker\.className\s*=\s*'plexisuite-kicker'/, 'the domain-items kicker is rendered');
    assert.match(domainItemsJs, /kicker\.textContent\s*=\s*'Templates'/, 'the kicker carries visible text');
});

test('raw --accent fill ink failed AA on the light surfaces and the hero wash', () => {
    const raw = parseOklch(resolveToken('light', '--accent'));
    for (const surface of LIGHT_SURFACES) {
        const before = contrast(raw, oklchToLinearRgb(parseOklch(resolveToken('light', surface))));
        assert.ok(before < 4.5,
            `light on ${surface}: raw fill ink was ${before.toFixed(2)}:1 (expected < 4.5)`);
    }
    const washBefore = contrast(raw, heroWashLin());
    assert.ok(washBefore < 4.5,
        `light on hero wash: raw fill ink was ${washBefore.toFixed(2)}:1 (expected < 4.5)`);
});

test('kicker/eyebrow use the theme-aware accent-ink token', () => {
    assert.match(labelBlock, /color:\s*var\(--accent-ink\)\s*;/,
        'the kicker/eyebrow must use the accent-text token');
    assert.doesNotMatch(labelBlock, /(?:^|\n)\s*color:\s*var\(--accent[,)]/,
        'raw --accent is a fill colour that fails AA on the shell and hero wash');
});

test('accent-ink clears AA on every light surface and hero wash, never regresses a theme', () => {
    const ink = accentInk('light');
    for (const surface of LIGHT_SURFACES) {
        const after = contrast(ink, oklchToLinearRgb(parseOklch(resolveToken('light', surface))));
        assert.ok(after >= 4.5,
            `light on ${surface}: label ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
    const washAfter = contrast(ink, heroWashLin());
    assert.ok(washAfter >= 4.5,
        `light on hero wash: label ink was ${washAfter.toFixed(2)}:1 (expected >= 4.5)`);
    for (const theme of THEMES.filter((t) => t !== 'light')) {
        assert.deepEqual(accentInk(theme), parseOklch(resolveToken(theme, '--accent')),
            `${theme ?? 'root'}: --accent-ink must stay an --accent alias`);
        const after = contrast(accentInk(theme), oklchToLinearRgb(parseOklch(resolveToken(theme, '--bg-primary'))));
        assert.ok(after >= 4.5,
            `${theme ?? 'root'} on --bg-primary: label ink was ${after.toFixed(2)}:1 (expected >= 4.5)`);
    }
});
