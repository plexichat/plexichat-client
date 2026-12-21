/**
 * `prefers-contrast: more` support.
 *
 * The client had no prefers-contrast handling at all: muted ink, hairline
 * boundaries and disabled-button attenuation kept their normal-theme values
 * no matter what the user asked the OS/browser for. base/variables.css now
 * promotes --text-muted to --text-secondary and both boundary tokens to that
 * muted ink while the preference is active, and components/buttons.css stops
 * fading disabled buttons (the dashed outline stays as the non-colour cue).
 *
 * This file reads the stylesheets as text, resolves the tokens per theme and
 * asserts the resulting WCAG contrast -- no DOM, no deep diffs (see
 * scripts/run-node-test.mjs for the memory-cap rationale).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const buttonsCss = readFileSync(new URL('../../src/css/components/buttons.css', import.meta.url), 'utf8');

const THEMES = [null, 'dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
const SURFACES = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-elevated', '--bg-hover'];
const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

/** Split a selector list on commas at parenthesis depth zero. */
function splitSelectors(prelude) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < prelude.length; i += 1) {
        if (prelude[i] === '(') depth += 1;
        else if (prelude[i] === ')') depth -= 1;
        else if (prelude[i] === ',' && depth === 0) {
            parts.push(prelude.slice(start, i).trim());
            start = i + 1;
        }
    }
    parts.push(prelude.slice(start).trim());
    return parts.filter(Boolean);
}

/**
 * Parse a stylesheet into style rules carrying their FULL at-rule context
 * (outermost first). A rule nested in @supports inside a media block keeps
 * both, and a rule in a plain @media block is never mistaken for a
 * prefers-contrast rule.
 */
function rulesWithContext(css) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [];
    const stack = [];
    let prelude = '';
    let i = 0;
    while (i < plain.length) {
        const ch = plain[i];
        if (ch === ';') { prelude = ''; i += 1; continue; }
        if (ch === '}') { stack.pop(); prelude = ''; i += 1; continue; }
        if (ch !== '{') { prelude += ch; i += 1; continue; }
        const head = prelude.trim().replace(/\s+/g, ' ');
        prelude = '';
        if (head.startsWith('@')) { stack.push(head); i += 1; continue; }
        let depth = 0;
        let close = i;
        for (; close < plain.length; close += 1) {
            if (plain[close] === '{') depth += 1;
            else if (plain[close] === '}') {
                depth -= 1;
                if (depth === 0) break;
            }
        }
        assert.equal(depth, 0, `unbalanced block for ${head}`);
        rules.push({ selectors: splitSelectors(head), context: [...stack], body: plain.slice(i + 1, close) });
        i = close + 1;
    }
    return rules;
}

/** Declarations of a rule body as a name -> value map. */
function declarations(body) {
    const map = new Map();
    for (const part of body.split(';')) {
        const colon = part.indexOf(':');
        if (colon === -1) continue;
        map.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
    }
    return map;
}

const isMoreContrast = (atRule) => /^@media\s*\(prefers-contrast:\s*more\)$/.test(atRule);
const isContrastQuery = (atRule) => /^@media\s*\(prefers-contrast\b/.test(atRule);
const inMoreContrast = (rule) => rule.context.some(isMoreContrast);

const variableRules = rulesWithContext(variablesCss);
const moreRules = variableRules.filter(inMoreContrast);

/** Token overrides the more-contrast block applies (later rules win). */
const overrides = new Map();
for (const rule of moreRules) {
    for (const [name, value] of declarations(rule.body)) overrides.set(name, value);
}

/** The CSS text of one theme block (or the whole palette for the root). */
function themeSection(theme) {
    if (theme === null) return variablesCss;
    const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
    assert.notEqual(start, -1, `missing theme block: ${theme}`);
    const rest = variablesCss.slice(start);
    const next = rest.indexOf('\n[data-theme=', 2);
    return next > 0 ? rest.slice(0, next) : rest;
}

/**
 * Resolve a token in a theme, following var() aliases, falling back to
 * :root. `layer` simulates a later media-query block winning the cascade:
 * like the real `[data-theme]` blocks it has equal specificity and sits on
 * the same element, so source order is what makes it win.
 */
function resolveToken(theme, name, layer = new Map()) {
    const sections = [themeSection(theme), themeSection(null)];
    const read = (token) => {
        if (layer.has(token)) return layer.get(token);
        for (const section of sections) {
            const m = section.match(new RegExp(`${token}:\\s*([^;]+);`));
            if (m) return m[1].trim();
        }
        return null;
    };
    const seen = new Set();
    let value = read(name);
    while (value && value.trim().startsWith('var(')) {
        const inner = value.match(/var\(([^,)]+)/);
        assert.ok(inner, `cannot follow alias: ${value}`);
        assert.ok(!seen.has(inner[1].trim()), `cyclic token alias at ${inner[1]}`);
        seen.add(inner[1].trim());
        value = read(inner[1].trim());
    }
    assert.ok(value, `missing token in ${theme ?? 'root'}: ${name}`);
    return value;
}

/** Parse `oklch(L% C hdeg)` into { L (0..1), C, h (deg) }. */
function parseOklch(value) {
    const m = value.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)deg\s*\)/);
    assert.ok(m, `unsupported OKLCH value: ${value}`);
    return { L: Number(m[1]) / (m[2] === '%' ? 100 : 1), C: Number(m[3]), h: Number(m[4]) };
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

function luminance(linearRgb) {
    return 0.2126 * linearRgb[0] + 0.7152 * linearRgb[1] + 0.0722 * linearRgb[2];
}

/** WCAG contrast ratio between two resolvable colour tokens. */
function contrast(theme, first, second, layer) {
    const a = luminance(oklchToLinearRgb(parseOklch(resolveToken(theme, first, layer))));
    const b = luminance(oklchToLinearRgb(parseOklch(resolveToken(theme, second, layer))));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const label = (theme) => theme ?? 'root';

test('the more-contrast token block is a real :root rule after every theme block', () => {
    assert.ok(moreRules.length >= 1, 'expected at least one @media (prefers-contrast: more) rule');
    for (const rule of moreRules) {
        assert.deepEqual(rule.selectors, [':root'],
            'the preference must retarget the root tokens, not one theme');
    }
    // Equal specificity to [data-theme]: source order is what lets it win.
    const plain = variablesCss.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(
        plain.lastIndexOf('@media (prefers-contrast: more)') > plain.lastIndexOf('[data-theme='),
        'the more-contrast block must be declared after every [data-theme] block',
    );
});

test('the more-contrast block promotes muted ink and both boundary tokens', () => {
    assert.equal(overrides.get('--text-muted'), 'var(--text-secondary)');
    assert.equal(overrides.get('--border'), 'var(--text-muted)');
    assert.equal(overrides.get('--border-subtle'), 'var(--text-muted)');
});

test('muted ink stays legible on every theme surface under more contrast', () => {
    for (const theme of THEMES) {
        for (const surface of SURFACES) {
            const before = contrast(theme, '--text-muted', surface);
            const after = contrast(theme, '--text-muted', surface, overrides);
            assert.ok(after >= AA_TEXT,
                `${label(theme)} muted ink on ${surface} is ${after.toFixed(2)}:1 (need >= ${AA_TEXT})`);
            assert.ok(after > before,
                `${label(theme)} muted ink on ${surface} did not improve (${before.toFixed(2)} -> ${after.toFixed(2)})`);
        }
    }
});

test('boundaries clear the 3:1 non-text minimum under more contrast', () => {
    for (const theme of THEMES) {
        for (const surface of SURFACES) {
            const before = contrast(theme, '--border', surface);
            const after = contrast(theme, '--border', surface, overrides);
            assert.ok(before < AA_NON_TEXT,
                `${label(theme)} ${surface}: the normal boundary already clears 3:1 (${before.toFixed(2)}), so this check would be vacuous`);
            assert.ok(after >= AA_NON_TEXT,
                `${label(theme)} boundary on ${surface} is ${after.toFixed(2)}:1 (need >= ${AA_NON_TEXT})`);
            assert.ok(after > before,
                `${label(theme)} boundary on ${surface} did not improve (${before.toFixed(2)} -> ${after.toFixed(2)})`);
        }
    }
});

test('the preference is scoped to more, never to less or a bare query', () => {
    const contrastRules = variableRules.filter((rule) => rule.context.some(isContrastQuery));
    assert.ok(contrastRules.length >= 1);
    for (const rule of contrastRules) {
        for (const atRule of rule.context.filter(isContrastQuery)) {
            assert.ok(isMoreContrast(atRule),
                `prefers-contrast must be value-scoped to more, got: ${atRule}`);
        }
    }
    // The palette already sits at the AA floor, so there is no safe room to
    // soften for `less`. If a future change adds one, it must come with a
    // deliberate contrast test instead of silently lowering these tokens.
    const lessRules = contrastRules.filter((rule) =>
        rule.context.some((atRule) => /prefers-contrast:\s*less/.test(atRule)));
    assert.deepEqual(lessRules, [], 'prefers-contrast: less must not soften the AA-floor tokens');
});

test('disabled buttons drop their fade and repaint with neutral tokens under more contrast', () => {
    const buttonRules = rulesWithContext(buttonsCss);
    const base = buttonRules.find((rule) => rule.context.length === 0
        && rule.selectors.includes('.btn:disabled'));
    assert.ok(base, 'missing base .btn:disabled rule');
    assert.match(base.body, /outline:\s*1px dashed var\(--border-strong\)/,
        'the non-colour disabled cue must survive');

    const override = buttonRules.find((rule) => inMoreContrast(rule)
        && rule.selectors.includes('.btn:disabled'));
    assert.ok(override, 'missing .btn:disabled override for prefers-contrast: more');
    const decls = declarations(override.body);
    assert.equal(decls.get('opacity'), '1', 'opacity attenuation must be dropped');
    assert.equal(decls.get('background'), 'var(--bg-tertiary)');
    assert.equal(decls.get('color'), 'var(--text-secondary)');
    assert.doesNotMatch(override.body, /!important/, 'the override wins by source order, not !important');

    // It must come after the base rule so the cascade actually applies it.
    const plain = buttonsCss.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(plain.lastIndexOf('.btn:disabled') > plain.indexOf('.btn:disabled'),
        'the more-contrast override must be declared after the base disabled rule');

    for (const theme of THEMES) {
        const ratio = contrast(theme, '--text-secondary', '--bg-tertiary');
        assert.ok(ratio >= AA_TEXT,
            `${label(theme)} disabled-button ink on --bg-tertiary is ${ratio.toFixed(2)}:1`);
    }
});

test('the contrast scan attributes rules to their full at-rule context (self-test)', () => {
    const synthetic = [
        '/* @media (prefers-contrast: more) { :root { --text-muted: red; } } */',
        '@media (width <= 600px) {',
        '    :root { --border: var(--border-strong); }',
        '}',
        '@media (prefers-contrast: more) {',
        '    :root { --text-muted: var(--text-secondary); }',
        '}',
    ].join('\n');
    const found = rulesWithContext(synthetic).filter(inMoreContrast);
    assert.equal(found.length, 1, 'the comment and the plain @media rule are not more-contrast rules');
    assert.deepEqual(found[0].selectors, [':root']);
    assert.match(found[0].body, /--text-muted:\s*var\(--text-secondary\)/);
});
