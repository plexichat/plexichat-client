/**
 * Message delivery-status tick contrast regression on dark surfaces.
 *
 * `.status-icon.sent` painted `--text-muted` ink at `font-size: var(--text-xs)`
 * (12px, normal-size text) on the channel surface `--bg-secondary`, then
 * composited the tick at `opacity: 0.6`. Its `.status-icon.delivered` sibling
 * did the same with `--accent` ink at `opacity: 0.8`. Computed from the live
 * tokens in variables.css (OKLCH -> linear sRGB -> alpha composite -> WCAG
 * luminance), the dimmed ink landed at:
 *
 *   .sent @0.6  -> dark 3.11:1   midnight 2.48:1   abyss 2.48:1
 *                forest 2.71:1   ocean 2.70:1      sunset 2.70:1   nord 3.46:1
 *   .delivered @0.8 -> sunset 3.91:1   nord 4.20:1
 *
 * Below AA's 4.5:1 floor for normal-size text. Undimmed, --text-muted clears
 * 5.25-6.83:1 and --accent clears 5.61-11.22:1 on --bg-secondary in every dark
 * theme, so the fix drops the alpha dimming; de-emphasis stays in the token
 * plus the single-check vs double-check glyph.
 *
 * Scalar CSS-token + numeric contrast assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const messagesCss = readFileSync(new URL('../../src/css/features/messages.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration block for an exact selector (comments stripped, line-anchored). */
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

/** Parse an `oklch(L% C hdeg)` value into { L (0..1), C, h (deg) }. */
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

/** OKLCH -> linear sRGB (Bjorn Ottosson's reference matrices). */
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
function linearToSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}
function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(lin) {
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrastLin(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function contrast(a, b) {
    return contrastLin(oklchToLinearRgb(a), oklchToLinearRgb(b));
}
/** Alpha-composite the ink over the surface in sRGB, then measure contrast. */
function dimmedContrast(ink, surface, alpha) {
    const fg = oklchToLinearRgb(ink).map(linearToSrgb);
    const bg = oklchToLinearRgb(surface).map(linearToSrgb);
    const mixed = fg.map((v, i) => srgbToLinear(v * alpha + bg[i] * (1 - alpha)));
    return contrastLin(mixed, bg.map(srgbToLinear));
}

const DARK_THEMES = [null, 'dark', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

test('delivery-status ticks keep their ink tokens at 12px and no longer alpha-dim', () => {
    const base = blockFor(messagesCss, '.status-icon');
    assert.match(base, /font-size:\s*var\(--text-xs\)\s*;/, 'normal-size text, so the 4.5:1 AA floor applies');
    const sent = blockFor(messagesCss, '.status-icon.sent');
    assert.match(sent, /color:\s*var\(--text-muted\)\s*;/, 'de-emphasis stays in the muted token');
    const delivered = blockFor(messagesCss, '.status-icon.delivered');
    assert.match(delivered, /color:\s*var\(--accent\)\s*;/, 'accent state stays in the accent token');
    for (const sel of ['.status-icon.sent', '.status-icon.delivered']) {
        const b = blockFor(messagesCss, sel);
        assert.doesNotMatch(b, /\bopacity\s*:/, `${sel} must not alpha-dim the ink below AA`);
    }
});

test('the message surface and tick inks resolve to OKLCH tokens in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        assert.match(resolveToken(theme, '--bg-secondary'), /^oklch\(/, `${theme ?? 'root'} surface`);
        assert.match(resolveToken(theme, '--text-muted'), /^oklch\(/, `${theme ?? 'root'} sent ink`);
        assert.match(resolveToken(theme, '--accent'), /^oklch\(/, `${theme ?? 'root'} delivered ink`);
    }
});

test('the old alpha-dimming failed AA on the message surface', () => {
    let sentFailed = 0;
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--text-muted'));
        if (dimmedContrast(ink, surface, 0.6) < 4.5) sentFailed += 1;
    }
    assert.equal(sentFailed, 8, `sent tick @0.6 failed AA in ${sentFailed}/8 dark themes`);
    // The accent ink sits higher above the surface than the muted one, so the
    // 0.8 dim does not drop it under AA in every theme; what the fix removes is
    // still a real loss, so alpha-compositing must cost contrast everywhere.
    const deliveredLosses = [];
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        const ink = parseOklch(resolveToken(theme, '--accent'));
        deliveredLosses.push(contrast(ink, surface) - dimmedContrast(ink, surface, 0.8));
    }
    assert.ok(
        deliveredLosses.every((loss) => loss > 0),
        `delivered tick @0.8 must lose contrast in every dark theme (losses: ${deliveredLosses.map((l) => l.toFixed(2)).join(', ')})`,
    );
    const rootSent = dimmedContrast(
        parseOklch(resolveToken(null, '--text-muted')),
        parseOklch(resolveToken(null, '--bg-secondary')),
        0.6,
    );
    assert.ok(rootSent < 3.5, `default sent tick was ${rootSent.toFixed(2)}:1`);
});

test('undimmed tick inks clear AA on the message surface in every dark theme', () => {
    for (const theme of DARK_THEMES) {
        const surface = parseOklch(resolveToken(theme, '--bg-secondary'));
        for (const token of ['--text-muted', '--accent']) {
            const after = contrast(parseOklch(resolveToken(theme, token)), surface);
            assert.ok(after >= 4.5, `${theme ?? 'root'}: ${token} was ${after.toFixed(2)}:1 (expected >= 4.5)`);
        }
    }
});
